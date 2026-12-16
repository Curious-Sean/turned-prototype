// Eigene ESLint-Regel: Texte der Oberfläche kommen aus dem Wörterbuch.
// Verboten sind in JSX sichtbarer Text und feste Zeichenketten in Attributen,
// die Menschen lesen (placeholder, title, alt, aria-label, label).
const LESBARE_ATTRIBUTE = new Set(["placeholder", "title", "alt", "aria-label", "label"]);

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    docs: { description: "Texte der Oberfläche müssen aus dem Wörterbuch kommen" },
    messages: {
      text: "Fester Text in der Oberfläche: \"{{text}}\". Nimm ihn ins Wörterbuch (src/shared/woerterbuch) auf.",
    },
    schema: [],
  },
  create(context) {
    function melden(node, text) {
      context.report({ node, messageId: "text", data: { text: text.trim().slice(0, 40) } });
    }
    return {
      JSXText(node) {
        if (/[\p{L}\p{N}]/u.test(node.value)) melden(node, node.value);
      },
      JSXExpressionContainer(node) {
        const e = node.expression;
        if (node.parent && node.parent.type === "JSXAttribute") return;
        if (e.type === "Literal" && typeof e.value === "string" && /[\p{L}\p{N}]/u.test(e.value)) melden(e, e.value);
        if (e.type === "TemplateLiteral" && e.quasis.some((q) => /[\p{L}]/u.test(q.value.cooked ?? ""))) melden(e, "`…`");
      },
      JSXAttribute(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : "";
        if (!LESBARE_ATTRIBUTE.has(name) || !node.value) return;
        const v = node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (v.type === "Literal" && typeof v.value === "string" && v.value.trim() !== "") melden(v, v.value);
      },
    };
  },
};
