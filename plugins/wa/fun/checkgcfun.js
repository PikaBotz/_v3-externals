// "for:anya.v3:wa@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import func from "#core/utilities.js";
import {
  FUN_CHECK_COMMANDS,
  randomCharacterResult,
  randomPercent,
} from "../../shared/fun/checkgcfun.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/checkgcfun.core.js",
      path: "plugins/shared/fun/checkgcfun.core.js",
    },
  ],
};

function resolveWhatsAppMembers(msg, args, gc_metadata) {
  const isRandom = /^(?:--random|random)$/i.test(String(args[0] || "").trim()) || /random/i.test(args.join(" "));
  if (isRandom) {
    const participants = gc_metadata?.participants || [];
    if (participants.length < 3) {
      return { error: "*❎ Minimum 3 members required to use random pick.*" };
    }
    return { members: [func.pickRandom(participants.map((v) => v.id))] };
  }
  if (msg.mentions && msg.mentions.length > 0) return { members: msg.mentions };
  if (msg.quoted && msg.quoted.sender) return { members: [msg.quoted.sender] };
  const numArg = args.map((a) => String(a || "").replace(/[^0-9]/g, "")).find((n) => n.length >= 6);
  if (numArg) return { members: [`${numArg}@s.whatsapp.net`] };
  return { members: [] };
}

export default [
  ...FUN_CHECK_COMMANDS.map(({ name, alias, react }) =>
    cmd(
      {
        name,
        alias: ["check" + name.split("check")[0], ...(alias || [])],
        react,
        category: "fun",
        usage: "@user | reply | random",
        exp: 20,
        rule: 5,
        desc: `Check ${name.split("check")[0]} score of tagged or replied members.`,
      },
      async (_AnyaBotV3, msg, { args, prefix, command, gc_metadata }) => {
        const { members, error } = resolveWhatsAppMembers(msg, args, gc_metadata);
        if (error) return { executed: false, metadata: await msg.reply(error) };
        if (!members.length) {
          return {
            executed: false,
            metadata: await msg.reply(`Tag or reply to a member!\n\n> _Or use \`${prefix + command} random\` for a random pick._`),
          };
        }

        const blocks = members.map(
          (m) => `👤 @${m.split("@")[0]}\n\`\`\`Probability : ${randomPercent()}%\`\`\``,
        );
        const cap = `*${react} « ${name.toUpperCase()} » ${react}*\n\n${blocks.join("\n\n")}\n\n> _Type \`${prefix + command} random\` for a random pick • ${Cg.FOOTER}_`;
        return {
          executed: true,
          metadata: await msg.reply(cap.trim(), { mentions: members }),
        };
      },
    ),
  ),

  cmd(
    {
      name: "charactercheck",
      alias: ["checkcharacter", "characheck", "checkchara"],
      react: "😶‍🌫️",
      category: "fun",
      usage: "@user | reply | random",
      exp: 20,
      rule: 5,
      desc: "Check a group member's character trait from 200+ Positive, Chaotic & Neutral traits.",
    },
    async (_AnyaBotV3, msg, { args, prefix, command, gc_metadata }) => {
      const { members, error } = resolveWhatsAppMembers(msg, args, gc_metadata);
      if (error) return { executed: false, metadata: await msg.reply(error) };
      if (!members.length) {
        return {
          executed: false,
          metadata: await msg.reply(`Tag or reply to a member!\n\n> _Or use \`${prefix + command} random\` for a random pick._`),
        };
      }

      const blocks = members.map((m) => {
        const c = randomCharacterResult();
        return `👤 @${m.split("@")[0]}\n\`\`\`Character : ${c.trait}\nVibe      : ${c.icon} ${c.vibe}\`\`\``;
      });
      const cap = `🎭 *« CHARACTER CHECK »* 🎭\n\n${blocks.join("\n\n")}\n\n> _Type \`${prefix + command} random\` for a random pick • ${Cg.FOOTER}_`;
      return {
        executed: true,
        metadata: await msg.reply(cap.trim(), { mentions: members }),
      };
    },
  ),
];
