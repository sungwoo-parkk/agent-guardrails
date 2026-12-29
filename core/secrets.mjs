/** Keys and tokens with a form that nothing else has. */
export const SECRET = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\bGOCSPX-[\w-]{20,}|\bAIza[\w-]{35}|\bAKIA[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}/;
