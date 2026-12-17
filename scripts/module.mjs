import { readFileSync } from "node:fs";
import { parse } from "acorn";
import { simple } from "acorn-walk";

// Inspect untrusted PR code without evaluating it.
const ast = parse(readFileSync(process.argv[2], "utf8"), {
  sourceType: "module", ecmaVersion: "latest",
});
function rejectImport() {
  throw Error("plugin.js must be self-contained");
}
simple(ast, {
  ImportDeclaration: rejectImport,
  ImportExpression: rejectImport,
  ExportAllDeclaration: rejectImport,
  ExportNamedDeclaration(node) { if (node.source) rejectImport(); },
  CallExpression(node) { if (node.callee.name === "require") rejectImport(); },
});
const declarations = ast.body.filter(n => n.type === "ExportNamedDeclaration").map(n => n.declaration);
const services = declarations.find(n => n?.kind === "const" && n.declarations[0].id.name === "inject")
  ?.declarations[0].init;
if (services?.type !== "ArrayExpression" ||
    !services.elements.every(n => typeof n?.value === "string") ||
    !declarations.some(n => n?.type === "FunctionDeclaration" && n.id.name === "apply" && !n.generator)) {
  throw Error("Expected export const inject = [...] and export function apply(ctx)");
}
