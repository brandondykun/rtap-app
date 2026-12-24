// For subflows/type.yaml: a regex for a field showing TEXT exactly, or as many dots as TEXT has characters (a password).
var t = String(TEXT);
output.typeRe = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '|' + '•'.repeat(t.length);
