import type { DatabaseRow } from "../api";

/**
 * Safe, zero-eval Google Sheets-style formula engine for Local Notion+ Databases.
 *
 * Supported syntax:
 *  - Column references: `[Column Name]`
 *  - Aggregate functions across all visible rows:
 *      SUM([Col]), AVERAGE([Col]) / AVG([Col]), MIN([Col]), MAX([Col]),
 *      COUNT([Col]), COUNTIF([Col], "value" | ">10")
 *  - Row-level functions:
 *      IF(cond, trueVal, falseVal), ROUND(num, digits?), ABS(num),
 *      CONCAT(a, b, ...), LEN(str), UPPER(str), LOWER(str)
 *  - Arithmetic & comparisons: +, -, *, /, (, ), =, ==, !=, <>, >, <, >=, <=
 */

type Val = number | string | boolean;

function toNum(v: Val): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  const cleaned = String(v).replace(/[,%$\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function isNumericString(s: string): boolean {
  const cleaned = s.replace(/[,%$\s]/g, "");
  return cleaned.length > 0 && Number.isFinite(Number(cleaned));
}

function matchCriteria(cellVal: string, criteria: string): boolean {
  const trimmed = criteria.trim();
  const cmp = trimmed.match(/^(>=|<=|!=|<>|>|<|=)\s*(.*)$/);
  if (cmp) {
    const [, op, rhs] = cmp;
    if (isNumericString(cellVal) && isNumericString(rhs)) {
      const a = toNum(cellVal);
      const b = toNum(rhs);
      if (op === ">=") return a >= b;
      if (op === "<=") return a <= b;
      if (op === ">") return a > b;
      if (op === "<") return a < b;
      if (op === "=") return a === b;
      return a !== b;
    }
    const a = cellVal.trim().toLowerCase();
    const b = rhs.trim().toLowerCase();
    if (op === "=") return a === b;
    if (op === "!=" || op === "<>") return a !== b;
    return false;
  }
  return cellVal.trim().toLowerCase() === trimmed.toLowerCase();
}

interface Token {
  type: "num" | "str" | "col" | "ident" | "op" | "lparen" | "rparen" | "comma";
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "[") {
      const end = expr.indexOf("]", i + 1);
      if (end === -1) throw new Error("Unclosed column reference");
      tokens.push({ type: "col", value: expr.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let s = "";
      while (j < n && expr[j] !== quote) {
        if (expr[j] === "\\" && j + 1 < n) {
          s += expr[j + 1];
          j += 2;
        } else {
          s += expr[j];
          j++;
        }
      }
      if (j >= n) throw new Error("Unclosed string");
      tokens.push({ type: "str", value: s });
      i = j + 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < n && /[0-9.]/.test(expr[j])) j++;
      tokens.push({ type: "num", value: expr.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ")" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", value: "," });
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "!=" || two === "<>" || two === "==") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/=<>".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_\u4e00-\u9fff]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_\u4e00-\u9fff]/.test(expr[j])) j++;
      tokens.push({ type: "ident", value: expr.slice(i, j) });
      i = j;
      continue;
    }
    throw new Error(`Unexpected character: ${ch}`);
  }
  return tokens;
}

class FormulaParser {
  private pos = 0;
  constructor(
    private tokens: Token[],
    private row: DatabaseRow | null,
    private allRows: DatabaseRow[]
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }
  private consume(): Token {
    return this.tokens[this.pos++];
  }

  parse(): Val {
    const v = this.parseComparison();
    if (this.pos < this.tokens.length) throw new Error("Unexpected trailing tokens");
    return v;
  }

  private parseComparison(): Val {
    let left = this.parseAddSub();
    while (this.peek()?.type === "op" && ["=", "==", "!=", "<>", ">", "<", ">=", "<="].includes(this.peek()!.value)) {
      const op = this.consume().value;
      const right = this.parseAddSub();
      const bothNum =
        (typeof left === "number" || isNumericString(String(left))) &&
        (typeof right === "number" || isNumericString(String(right)));
      if (bothNum) {
        const a = toNum(left);
        const b = toNum(right);
        if (op === "=" || op === "==") left = a === b;
        else if (op === "!=" || op === "<>") left = a !== b;
        else if (op === ">") left = a > b;
        else if (op === "<") left = a < b;
        else if (op === ">=") left = a >= b;
        else left = a <= b;
      } else {
        const a = String(left).trim().toLowerCase();
        const b = String(right).trim().toLowerCase();
        if (op === "=" || op === "==") left = a === b;
        else if (op === "!=" || op === "<>") left = a !== b;
        else if (op === ">") left = a > b;
        else if (op === "<") left = a < b;
        else if (op === ">=") left = a >= b;
        else left = a <= b;
      }
    }
    return left;
  }

  private parseAddSub(): Val {
    let left = this.parseMulDiv();
    while (this.peek()?.type === "op" && (this.peek()!.value === "+" || this.peek()!.value === "-")) {
      const op = this.consume().value;
      const right = this.parseMulDiv();
      if (op === "+") left = toNum(left) + toNum(right);
      else left = toNum(left) - toNum(right);
    }
    return left;
  }

  private parseMulDiv(): Val {
    let left = this.parseUnary();
    while (this.peek()?.type === "op" && (this.peek()!.value === "*" || this.peek()!.value === "/")) {
      const op = this.consume().value;
      const right = this.parseUnary();
      if (op === "*") left = toNum(left) * toNum(right);
      else {
        const denom = toNum(right);
        left = denom === 0 ? 0 : toNum(left) / denom;
      }
    }
    return left;
  }

  private parseUnary(): Val {
    if (this.peek()?.type === "op" && this.peek()!.value === "-") {
      this.consume();
      return -toNum(this.parseUnary());
    }
    if (this.peek()?.type === "op" && this.peek()!.value === "+") {
      this.consume();
      return toNum(this.parseUnary());
    }
    return this.parsePrimary();
  }

  private colValues(colName: string): string[] {
    return this.allRows.map((r) => String(r.cells[colName] ?? "")).filter((v) => !v.trim().startsWith("="));
  }

  private parsePrimary(): Val {
    const tok = this.peek();
    if (!tok) throw new Error("Unexpected end of expression");

    if (tok.type === "num") {
      this.consume();
      return Number(tok.value);
    }
    if (tok.type === "str") {
      this.consume();
      return tok.value;
    }
    if (tok.type === "col") {
      this.consume();
      const raw = this.row ? String(this.row.cells[tok.value] ?? "") : "";
      if (isNumericString(raw)) return toNum(raw);
      return raw;
    }
    if (tok.type === "lparen") {
      this.consume();
      const v = this.parseComparison();
      if (this.peek()?.type !== "rparen") throw new Error("Missing closing ')'");
      this.consume();
      return v;
    }
    if (tok.type === "ident") {
      const name = this.consume().value.toUpperCase();
      if (name === "TRUE") return true;
      if (name === "FALSE") return false;
      if (this.peek()?.type !== "lparen") {
        // Bare identifier treated as column name if present on row
        const raw = this.row ? String(this.row.cells[tok.value] ?? "") : "";
        return isNumericString(raw) ? toNum(raw) : raw;
      }
      this.consume(); // '('

      // Aggregate functions that take a [Column] argument
      if (["SUM", "AVERAGE", "AVG", "MIN", "MAX", "COUNT"].includes(name)) {
        const next = this.peek();
        if (next?.type === "col") {
          const colName = this.consume().value;
          if (this.peek()?.type !== "rparen") throw new Error("Missing ')'");
          this.consume();
          const vals = this.colValues(colName);
          if (name === "COUNT") return vals.filter((v) => v.trim() !== "").length;
          const nums = vals.filter(isNumericString).map(toNum);
          if (nums.length === 0) return 0;
          if (name === "SUM") return nums.reduce((a, b) => a + b, 0);
          if (name === "AVERAGE" || name === "AVG") return nums.reduce((a, b) => a + b, 0) / nums.length;
          if (name === "MIN") return Math.min(...nums);
          return Math.max(...nums);
        }
      }

      if (name === "COUNTIF") {
        const colTok = this.peek();
        if (colTok?.type === "col") {
          const colName = this.consume().value;
          if (this.peek()?.type !== "comma") throw new Error("COUNTIF requires criteria");
          this.consume();
          const criteria = String(this.parseComparison());
          if (this.peek()?.type !== "rparen") throw new Error("Missing ')'");
          this.consume();
          const vals = this.colValues(colName);
          return vals.filter((v) => matchCriteria(v, criteria)).length;
        }
      }

      const args: Val[] = [];
      if (this.peek()?.type !== "rparen") {
        args.push(this.parseComparison());
        while (this.peek()?.type === "comma") {
          this.consume();
          args.push(this.parseComparison());
        }
      }
      if (this.peek()?.type !== "rparen") throw new Error("Missing ')'");
      this.consume();

      if (name === "SUM") return args.reduce<number>((acc, v) => acc + toNum(v), 0);
      if (name === "AVERAGE" || name === "AVG") {
        return args.length ? args.reduce<number>((acc, v) => acc + toNum(v), 0) / args.length : 0;
      }
      if (name === "MIN") return args.length ? Math.min(...args.map(toNum)) : 0;
      if (name === "MAX") return args.length ? Math.max(...args.map(toNum)) : 0;
      if (name === "COUNT") return args.filter((v) => String(v).trim() !== "").length;
      if (name === "IF") {
        const cond = Boolean(args[0]);
        return cond ? (args[1] ?? "") : (args[2] ?? "");
      }
      if (name === "ROUND") {
        const num = toNum(args[0] ?? 0);
        const digits = Math.max(0, Math.min(8, Math.floor(toNum(args[1] ?? 0))));
        const factor = Math.pow(10, digits);
        return Math.round(num * factor) / factor;
      }
      if (name === "ABS") return Math.abs(toNum(args[0] ?? 0));
      if (name === "CONCAT") return args.map((v) => String(v)).join("");
      if (name === "LEN") return String(args[0] ?? "").length;
      if (name === "UPPER") return String(args[0] ?? "").toUpperCase();
      if (name === "LOWER") return String(args[0] ?? "").toLowerCase();
      throw new Error(`Unknown function: ${name}`);
    }

    throw new Error(`Unexpected token: ${tok.value}`);
  }
}

export function evaluateFormula(
  expression: string,
  row: DatabaseRow | null,
  allRows: DatabaseRow[]
): string {
  const raw = (expression || "").trim();
  if (!raw.startsWith("=")) return raw;
  const body = raw
    .slice(1)
    .trim()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/，/g, ",")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/＝/g, "=");
  if (!body) return "";
  try {
    const tokens = tokenize(body);
    const parser = new FormulaParser(tokens, row, allRows);
    const res = parser.parse();
    if (typeof res === "number") {
      if (!Number.isFinite(res)) return "#ERR";
      return Number.isInteger(res) ? String(res) : String(Number(res.toFixed(2)));
    }
    if (typeof res === "boolean") return res ? "TRUE" : "FALSE";
    return String(res);
  } catch {
    return "#ERR";
  }
}

export type SummaryMetric = "none" | "count" | "sum" | "avg" | "min" | "max" | "done_pct";

export function computeColumnSummary(
  colName: string,
  metric: SummaryMetric,
  rows: DatabaseRow[]
): string {
  if (metric === "none") return "";
  const resolvedVals = rows.map((r) => {
    const raw = String(r.cells[colName] ?? "").trim();
    return raw.startsWith("=") ? evaluateFormula(raw, r, rows).trim() : raw;
  });
  if (metric === "count") {
    return `計數 ${resolvedVals.filter((v) => v !== "").length}`;
  }
  if (metric === "done_pct") {
    if (rows.length === 0) return "0%";
    const doneCount = resolvedVals.filter((v) =>
      ["done", "已完成", "完成", "true", "yes"].includes(v.toLowerCase())
    ).length;
    return `完成 ${Math.round((doneCount / rows.length) * 100)}%`;
  }
  const nums = resolvedVals.filter(isNumericString).map(toNum);
  if (nums.length === 0) return "—";
  if (metric === "sum") return `加總 ${nums.reduce((a, b) => a + b, 0).toLocaleString()}`;
  if (metric === "avg") {
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return `平均 ${Number(avg.toFixed(2)).toLocaleString()}`;
  }
  if (metric === "min") return `最小 ${Math.min(...nums).toLocaleString()}`;
  if (metric === "max") return `最大 ${Math.max(...nums).toLocaleString()}`;
  return "";
}
