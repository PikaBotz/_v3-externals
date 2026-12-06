// "for:anya.v3:wa@>=3.1.0"
import { cmd } from "#core/plugins.js";
import {
  WAIFU_SFW_CATEGORIES,
  fetchWaifuSfwImage,
  resolveWaifuCategory,
} from "#plugins/shared/fun/waifu-sfw.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/waifu-sfw.core.js",
      path: "plugins/shared/fun/waifu-sfw.core.js",
    },
  ],
};

function buildWaHubText(prefix = ".") {
  const lines = WAIFU_SFW_CATEGORIES.map((cat) => {
    const aliasText = cat.aliases.length ? ` _(${cat.aliases.map((a) => prefix + a).join(", ")})_` : "";
    return `• ${cat.emoji} \`${prefix}${cat.cmdName}\`${aliasText} — ${cat.label}`;
  });

  return (
    `🌸 *WAIFU SFW GALLERY (${WAIFU_SFW_CATEGORIES.length})*\n\n` +
    lines.join("\n") +
    `\n\n> _Usage: \`${prefix}waifu\`, \`${prefix}neko\`, \`${prefix}uniwaifu\`, or \`${prefix}waifupic <type>\`_`
  );
}

async function sendWaWaifuCard(msg, category) {
  try {
    const res = await fetchWaifuSfwImage(category);
    const captionLines = [`${category.emoji} *WAIFU SFW • ${category.label}*`];
    if (res.artist) captionLines.push(`🎨 *Artist :* ${res.artist}`);
    if (res.sourceUrl) captionLines.push(`🔗 *Source :* ${res.sourceUrl}`);
    captionLines.push(
      "",
      `_*Reply with a number below:*_`,
      `\`1️⃣\` Next ${category.label}`,
      "",
      `> _wsfw:${category.key}_`,
    );

    return {
      executed: true,
      metadata: await msg.reply({
        image: res.buffer,
        mimetype: res.mime,
        caption: captionLines.join("\n"),
      }),
    };
  } catch (err) {
    global.logIt?.warn?.(`WA Waifu SFW '${category.key}' failed: ${err?.message || err}`, { label: "[WAIFU]" });
    return {
      executed: false,
      metadata: await msg.reply("❌ *Couldn't load SFW anime artwork right now. Please try again!*"),
    };
  }
}

export default [
  cmd(
    {
      name: "waifupic",
      alias: ["waifupics", "waifusfw"],
      react: "🌸",
      category: "fun",
      usage: "[category]",
      desc: "Browse or fetch high-res SFW anime waifu, neko, kitsune, husbando, maid, uniwaifu, shinobu & megumin art.",
      exp: 35,
    },
    async (_AnyaBotV3, msg, { args, prefix, command }) => {
      const sub = String(args[0] || "").trim().toLowerCase();
      if (!sub) {
        return {
          executed: true,
          metadata: await msg.reply(buildWaHubText(prefix)),
        };
      }

      const category = resolveWaifuCategory(sub);
      if (!category) {
        return {
          executed: false,
          metadata: await msg.reply(
            `❌ *Unknown SFW category* \`${sub}\`.\n\n> _Send \`${prefix}${command}\` to see all ${WAIFU_SFW_CATEGORIES.length} categories._`,
          ),
        };
      }

      return sendWaWaifuCard(msg, category);
    },
  ),

  ...WAIFU_SFW_CATEGORIES.map((category) =>
    cmd(
      {
        name: category.cmdName,
        ...(category.aliases.length ? { alias: category.aliases } : {}),
        react: category.emoji,
        category: "fun",
        desc: category.desc,
        exp: 35,
      },
      async (_AnyaBotV3, msg) => sendWaWaifuCard(msg, category),
    ),
  ),

  // Self-contained `1` reply shortcut for "Next <Category>" without modifying core wa/num-buttons.js
  cmd({ on: "text" }, async (_AnyaBotV3, msg) => {
    if (String(msg.body || "").trim() !== "1") return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    const match = quotedText.match(/_wsfw:([a-z0-9_-]+)_/i);
    if (!match?.[1]) return;

    const category = resolveWaifuCategory(match[1]);
    if (!category) return;
    await sendWaWaifuCard(msg, category);
  }),
];
