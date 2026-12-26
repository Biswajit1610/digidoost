type Token =
  | { type: 'num'; value: number }
  | { type: 'op'; value: string }
  | { type: 'fn'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const ALLOWED_FNS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  pow: Math.pow,
  min: Math.min,
  max: Math.max,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
};

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[\d.]/.test(expr[i])) numStr += expr[i++];
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z]/.test(expr[i])) ident += expr[i++];
      const lower = ident.toLowerCase();
      if (lower === 'pi') tokens.push({ type: 'num', value: Math.PI });
      else if (lower === 'e') tokens.push({ type: 'num', value: Math.E });
      else if (ALLOWED_FNS[lower]) tokens.push({ type: 'fn', value: lower });
      else throw new Error(`Unsupported symbol: ${ident}`);
      continue;
    }
    if ('+-*/^%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    throw new Error(`Unexpected character in expression: ${ch}`);
  }
  return tokens;
}

export function evaluateMathExpression(rawExpression: string): number {
  const cleaned = rawExpression.trim().replace(/×/g, '*').replace(/÷/g, '/');
  if (!cleaned || cleaned.length > 200) throw new Error('Invalid math expression length');
  const tokens = tokenize(cleaned);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let val = parseTerm();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*\/%]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero');
      val = op === '*' ? val * right : op === '/' ? val / right : val % right;
    }
    return val;
  }

  function parsePower(): number {
    let val = parseUnary();
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      val = Math.pow(val, parsePower());
    }
    return val;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume();
      return -parsePrimary();
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'fn') {
      consume();
      const open = consume();
      if (!open || open.type !== 'paren' || open.value !== '(') {
        throw new Error(`Expected '(' after function ${tok.value}`);
      }
      const args: number[] = [];
      if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
        args.push(parseExpression());
        while (peek()?.type === 'comma') {
          consume();
          args.push(parseExpression());
        }
      }
      const close = consume();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Expected closing parenthesis');
      }
      const result = ALLOWED_FNS[tok.value](...args);
      if (!Number.isFinite(result)) throw new Error('Math result is not finite');
      return result;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const val = parseExpression();
      const close = consume();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Unmatched parenthesis');
      }
      return val;
    }
    throw new Error('Invalid syntax');
  }

  const finalVal = parseExpression();
  if (pos < tokens.length) throw new Error('Unexpected trailing tokens');
  return Number(finalVal.toFixed(10));
}
