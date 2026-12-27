/**
 * A phone keeps `:hover` on what was tapped last until the next tap, so a chip that was just
 * switched off still looks picked. In the redesign's sheets, `:hover` answers a pointer that can
 * hover and nothing else. The sheets say `:hover` as usual; this wraps it.
 */
const SHEETS = /[\\/]styles[\\/]uplift[\\/]/;

/** @type {import("postcss").PluginCreator<void>} */
module.exports = () => ({
  postcssPlugin: "hover-needs-a-pointer",
  OnceExit(root, { AtRule }) {
    if (!SHEETS.test(root.source?.input.file ?? "")) return;
    // Next brings a postcss of its own, so a node is known by its type and not by its class.
    // Listed first: a walk would meet each rule again inside the wrapper it has just been given.
    /** @type {import("postcss").Rule[]} */
    const rules = [];
    root.walkRules(/:hover/, (rule) => {
      if (!(rule.parent && "params" in rule.parent && /hover/.test(String(rule.parent.params)))) rules.push(rule);
    });
    for (const rule of rules) {
      const hover = rule.selectors.filter((selector) => selector.includes(":hover"));
      const rest = rule.selectors.filter((selector) => !selector.includes(":hover"));
      const guarded = rule.clone();
      guarded.selectors = hover;
      const media = new AtRule({ name: "media", params: "(hover: hover)", source: rule.source });
      media.append(guarded);
      rule.after(media);
      if (rest.length > 0) rule.selectors = rest;
      else rule.remove();
    }
  },
});
module.exports.postcss = true;
