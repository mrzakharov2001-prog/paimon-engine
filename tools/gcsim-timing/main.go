// Разовое извлечение таймингов из исходников gcsim v2.47.2 (MIT, см. licenses/gcsim-MIT.txt).
// Читает код как текст (go/parser), ничего из gcsim не запускает и не импортирует.
//
//	go run . <путь к gcsim v2.47.2> <путь к paimon-engine>
package main

import (
	"bytes"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

var (
	fset     = token.NewFileSet()
	wantName = regexp.MustCompile(`(?i)hitmarks?|release|frames|tick|delay|first|interval|dur|start|cd`)
)

func text(n ast.Node) string {
	var b bytes.Buffer
	printer.Fprint(&b, fset, n)
	return b.String()
}

type env map[string]any

// eval считает только константные выражения; всё остальное — ok=false.
func eval(e ast.Expr, vars env) (any, bool) {
	switch x := e.(type) {
	case *ast.BasicLit:
		if x.Kind == token.INT || x.Kind == token.FLOAT {
			f, err := strconv.ParseFloat(x.Value, 64)
			return f, err == nil
		}
	case *ast.Ident:
		if x.Name == "true" || x.Name == "false" {
			return x.Name == "true", true
		}
		v, ok := vars[x.Name]
		return v, ok
	case *ast.ParenExpr:
		return eval(x.X, vars)
	case *ast.UnaryExpr:
		if v, ok := eval(x.X, vars); ok && x.Op == token.SUB {
			if f, ok := v.(float64); ok {
				return -f, true
			}
		}
	case *ast.BinaryExpr:
		a, ok1 := eval(x.X, vars)
		b, ok2 := eval(x.Y, vars)
		f, ok3 := a.(float64)
		g, ok4 := b.(float64)
		if ok1 && ok2 && ok3 && ok4 {
			switch x.Op {
			case token.ADD:
				return f + g, true
			case token.SUB:
				return f - g, true
			case token.MUL:
				return f * g, true
			case token.QUO:
				if g != 0 {
					return f / g, true
				}
			}
		}
	case *ast.CompositeLit:
		out := []any{}
		for _, el := range x.Elts {
			if _, keyed := el.(*ast.KeyValueExpr); keyed {
				return nil, false
			}
			v, ok := eval(el, vars)
			if !ok {
				return nil, false
			}
			out = append(out, v)
		}
		return out, true
	case *ast.IndexExpr:
		a, ok1 := eval(x.X, vars)
		i, ok2 := eval(x.Index, vars)
		arr, ok3 := a.([]any)
		n, ok4 := i.(float64)
		if ok1 && ok2 && ok3 && ok4 && int(n) >= 0 && int(n) < len(arr) {
			return arr[int(n)], true
		}
	}
	return nil, false
}

type attack map[string]any

type result struct {
	Source  string                    `json:"gcsimDir"`
	Values  map[string]any            `json:"values"`
	Cancels map[string]map[string]any `json:"cancels"`
	Attacks []attack                  `json:"attacks"`
}

// "attackFrames[0][action.ActionAttack]" -> ключ "attackFrames[0]", поле "ActionAttack"
func splitFrameLHS(e ast.Expr, vars env) (string, string, bool) {
	ix, ok := e.(*ast.IndexExpr)
	if !ok {
		return "", "", false
	}
	sel, ok := ix.Index.(*ast.SelectorExpr)
	if !ok {
		return "", "", false
	}
	key, ok := frameKey(ix.X, vars)
	return key, sel.Sel.Name, ok
}

func frameKey(e ast.Expr, vars env) (string, bool) {
	switch x := e.(type) {
	case *ast.Ident:
		return x.Name, true
	case *ast.IndexExpr:
		base, ok := frameKey(x.X, vars)
		i, ok2 := eval(x.Index, vars)
		n, ok3 := i.(float64)
		if ok && ok2 && ok3 {
			return base + "[" + strconv.Itoa(int(n)) + "]", true
		}
	}
	return "", false
}

// "ICDTag" -> "icdTag", "HitlagFactor" -> "hitlagFactor"
func jsonKey(k string) string {
	if strings.HasPrefix(k, "ICD") {
		return "icd" + k[3:]
	}
	return strings.ToLower(k[:1]) + k[1:]
}

func readChar(dir string) (result, int) {
	r := result{Source: filepath.Base(dir), Values: map[string]any{}, Cancels: map[string]map[string]any{}, Attacks: []attack{}}
	files, _ := filepath.Glob(filepath.Join(dir, "*.go"))
	sort.Strings(files)
	var parsed []*ast.File
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") || strings.HasSuffix(f, ".dm.go") {
			continue
		}
		af, err := parser.ParseFile(fset, f, nil, 0)
		if err != nil {
			panic(err)
		}
		parsed = append(parsed, af)
	}
	vars := env{}
	skipped := 0
	// два прохода: константы могут ссылаться на объявленные в другом файле
	for pass := 0; pass < 2; pass++ {
		for _, af := range parsed {
			for _, d := range af.Decls {
				g, ok := d.(*ast.GenDecl)
				if !ok {
					continue
				}
				for _, s := range g.Specs {
					v, ok := s.(*ast.ValueSpec)
					if !ok {
						continue
					}
					for i, name := range v.Names {
						if i >= len(v.Values) {
							continue
						}
						if val, ok := eval(v.Values[i], vars); ok {
							vars[name.Name] = val
						}
					}
				}
			}
		}
	}
	for k, v := range vars {
		if wantName.MatchString(k) {
			r.Values[k] = v
		}
	}
	for _, af := range parsed {
		for _, d := range af.Decls {
			fn, ok := d.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				switch x := n.(type) {
				case *ast.AssignStmt:
					if fn.Name.Name != "init" || len(x.Lhs) != 1 || len(x.Rhs) != 1 {
						return true
					}
					if call, ok := x.Rhs[0].(*ast.CallExpr); ok {
						sel, ok := call.Fun.(*ast.SelectorExpr)
						if ok && (sel.Sel.Name == "InitAbilSlice" || sel.Sel.Name == "InitNormalCancelSlice") {
							key, ok := frameKey(x.Lhs[0], vars)
							total, ok2 := eval(call.Args[len(call.Args)-1], vars)
							if ok && ok2 {
								m := map[string]any{"default": total}
								if len(call.Args) == 2 {
									if hit, ok := eval(call.Args[0], vars); ok {
										m["hitmark"] = hit
										m["ActionAttack"] = hit
									}
								}
								r.Cancels[key] = m
							} else {
								skipped++
							}
						}
						return true
					}
					if key, field, ok := splitFrameLHS(x.Lhs[0], vars); ok {
						if val, ok := eval(x.Rhs[0], vars); ok && r.Cancels[key] != nil {
							r.Cancels[key][field] = val
						} else {
							skipped++
						}
					}
				case *ast.CompositeLit:
					if x.Type == nil || !strings.HasSuffix(text(x.Type), ".AttackInfo") {
						return true
					}
					a := attack{"func": fn.Name.Name}
					for _, el := range x.Elts {
						kv, ok := el.(*ast.KeyValueExpr)
						if !ok {
							continue
						}
						k := text(kv.Key)
						switch k {
						case "Abil":
							if lit, ok := kv.Value.(*ast.BasicLit); ok {
								a["abil"], _ = strconv.Unquote(lit.Value)
							} else {
								a["abil"] = text(kv.Value)
							}
						case "ICDTag", "ICDGroup", "Element", "StrikeType", "AttackTag":
							t := text(kv.Value)
							a[jsonKey(k)] = t[strings.LastIndex(t, ".")+1:]
						case "Durability", "HitlagHaltFrames", "HitlagFactor", "CanBeDefenseHalted", "PoiseDMG":
							key := jsonKey(k)
							if val, ok := eval(kv.Value, vars); ok {
								a[key] = val
							} else {
								a[key+"Expr"] = text(kv.Value)
							}
						}
					}
					r.Attacks = append(r.Attacks, a)
				}
				return true
			})
		}
	}
	return r, skipped
}

// таблицы ICD: группа -> таймер сброса (кадры) и последовательности gauge/урона
func readICD(gcsim string) map[string]map[string]any {
	f, err := parser.ParseFile(fset, filepath.Join(gcsim, "pkg/core/attacks/icd_groups.dm.go"), nil, 0)
	if err != nil {
		panic(err)
	}
	names := map[string]string{"ICDGroupResetTimer": "resetFrames", "ICDGroupEleApplicationSequence": "gaugeSequence", "ICDGroupDamageSequence": "damageSequence"}
	out := map[string]map[string]any{}
	ast.Inspect(f, func(n ast.Node) bool {
		v, ok := n.(*ast.ValueSpec)
		if !ok || len(v.Names) != 1 || len(v.Values) != 1 || names[v.Names[0].Name] == "" {
			return true
		}
		for _, el := range v.Values[0].(*ast.CompositeLit).Elts {
			kv := el.(*ast.KeyValueExpr)
			g := text(kv.Key)
			val := kv.Value
			if c, ok := val.(*ast.CompositeLit); ok && c.Type == nil {
				c.Type = ast.NewIdent("list")
			}
			x, ok := eval(val, env{})
			if !ok {
				panic("ICD: " + g)
			}
			if out[g] == nil {
				out[g] = map[string]any{}
			}
			out[g][names[v.Names[0].Name]] = x
		}
		return false
	})
	return out
}

func main() {
	gcsim, repo := os.Args[1], os.Args[2]
	var chars []struct {
		ID string `json:"id"`
	}
	b, err := os.ReadFile(filepath.Join(repo, "data/characters.json"))
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(b, &chars); err != nil {
		panic(err)
	}
	ids := []string{}
	for _, c := range chars {
		ids = append(ids, c.ID)
	}
	sort.Strings(ids)

	var lines []string
	missing := []string{}
	skipped, attacks, cancels := 0, 0, 0
	for _, id := range ids {
		parts := strings.Split(id, "_")
		dir := ""
		for _, k := range []string{strings.Join(parts, ""), parts[len(parts)-1], parts[0]} {
			p := filepath.Join(gcsim, "internal/characters", k)
			if st, err := os.Stat(p); err == nil && st.IsDir() {
				dir = p
				break
			}
		}
		if dir == "" {
			missing = append(missing, id)
			continue
		}
		r, s := readChar(dir)
		if len(r.Attacks) == 0 {
			missing = append(missing, id)
			continue
		}
		skipped += s
		attacks += len(r.Attacks)
		cancels += len(r.Cancels)
		k, _ := json.Marshal(id)
		v, _ := json.Marshal(r)
		lines = append(lines, "  "+string(k)+": "+string(v))
	}
	m, _ := json.Marshal(missing)
	icd, _ := json.Marshal(readICD(gcsim))
	out := "{\"schema\":1,\"source\":\"gcsim v2.47.2 (MIT, licenses/gcsim-MIT.txt)\",\"unit\":\"кадры, 60 в секунду\",\n" +
		"\"icdGroups\":" + string(icd) + ",\n\"missing\":" + string(m) + ",\n\"characters\":{\n" + strings.Join(lines, ",\n") + "\n}}\n"
	if err := os.WriteFile(filepath.Join(repo, "data/combat_timing.json"), []byte(out), 0o644); err != nil {
		panic(err)
	}
	os.Stdout.WriteString("персонажей " + strconv.Itoa(len(lines)) + ", атак " + strconv.Itoa(attacks) +
		", наборов отмен " + strconv.Itoa(cancels) + ", пропущено выражений " + strconv.Itoa(skipped) + ", нет: " + string(m) + "\n")
}
