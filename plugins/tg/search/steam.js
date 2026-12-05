// "for:anya.v3:tg@>=3.1.0"

import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import { downloadVerifiedImage } from "#services/search/index.js";
import { H, textFromQuotedOrArgs } from "#tg/utils.js";
import { fetchSteamAppDetails, searchSteamStore } from "../../shared/search/steam.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/search/steam.core.js",
      path: "plugins/shared/search/steam.core.js",
    },
  ],
};

const { b, i, code, quote, esc } = H;

function formatSteamCardHtml(d) {
  const lines = [
    `🎮 ${b("STEAM STORE (USD)")}`,
    "",
    `❖ ${b("Title :")} ${esc(d.name)}`,
    `❖ ${b("App ID :")} ${code(d.appId)}`,
    `❖ ${b("Price :")} ${code(d.priceText)}`,
    `❖ ${b("Release :")} ${esc(d.releaseDate)}`,
    `❖ ${b("Platforms :")} ${esc(d.platforms)}`,
    `❖ ${b("Genres :")} ${esc(d.genres)}`,
    ...(d.metacritic !== "N/A" ? [`❖ ${b("Metacritic :")} ⭐ ${code(d.metacritic)}`] : []),
    ...(d.recommendations !== "N/A" ? [`❖ ${b("Reviews :")} 👍 ${code(d.recommendations)}`] : []),
    `❖ ${b("Developer :")} ${esc(d.developers)}`,
    ...(d.publishers !== "N/A" && d.publishers !== d.developers ? [`❖ ${b("Publisher :")} ${esc(d.publishers)}`] : []),
    "",
    quote(d.description),
  ];
  return lines.join("\n").trim();
}

function buildSteamKeyboard(detail, matches = [], ownerId = "") {
  const rows = [[{ text: "🛒 Open on Steam", url: detail.url }]];
  const others = matches.filter((m) => String(m.appId) !== String(detail.appId)).slice(0, 4);
  if (others.length > 0) {
    rows.push(
      others.slice(0, 2).map((m) => ({
        text: `🎮 ${m.name.slice(0, 18)}`,
        callback_data: `stm:${ownerId}:${m.appId}`,
      })),
    );
    if (others.length > 2) {
      rows.push(
        others.slice(2, 4).map((m) => ({
          text: `🎮 ${m.name.slice(0, 18)}`,
          callback_data: `stm:${ownerId}:${m.appId}`,
        })),
      );
    }
  }
  return { inline_keyboard: rows };
}

export default [
  cmd(
    {
      name: "steam",
      alias: ["steamsearch", "steamgame"],
      react: "🎮",
      category: "search",
      platform: "TG",
      usage: "<game title | appId>",
      exp: 25,
      desc: "Search Steam Store games with USD pricing, discounts, platforms, and ratings.",
    },
    async (_bot, msg, { args, prefix, command }) => {
      const query = textFromQuotedOrArgs(msg, args);
      if (!query) {
        return {
          executed: false,
          metadata: await msg.html(
            `🎮 ${b("Provide a game name or Steam AppID!")}\n\n${quote(`Example: ${prefix + command} Elden Ring`)}`,
          ),
        };
      }

      const waiting = await msg.wa(Cg.RESPONSE.wait);
      const res = await searchSteamStore(query, { limit: 5 });
      if (!res.ok || !res.topDetail) {
        return {
          executed: false,
          metadata: await msg.edit(`❎ ${res.error || "No Steam games found!"}`, {
            message_id: waiting.message_id,
          }),
        };
      }

      const d = res.topDetail;
      const caption = formatSteamCardHtml(d);
      const replyMarkup = buildSteamKeyboard(d, res.results, msg.sender);

      const banner = d.headerImage ? await downloadVerifiedImage(d.headerImage) : null;
      if (banner?.buffer) {
        await msg.delete(waiting).catch(() => {});
        const sent = await msg.reply({
          photo: { source: banner.buffer, filename: `steam-${d.appId}.${banner.ext || "jpg"}` },
          caption,
          parse_mode: "HTML",
          reply_markup: replyMarkup,
        });
        return { executed: true, metadata: sent };
      }

      const edited = await msg
        .edit(caption, {
          message_id: waiting.message_id,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: replyMarkup,
        })
        .catch(() => msg.reply(caption, { parse_mode: "HTML", reply_markup: replyMarkup }));
      return { executed: true, metadata: edited };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || !data.startsWith("stm:")) return;
    const parts = data.split(":");
    const ownerId = parts[1];
    const appId = parts[2];
    const tapperId = String(ctx.from?.id ?? "");
    const answer = (text, showAlert = false) =>
      ctx.answerCbQuery(text, { show_alert: showAlert }).catch(() => null);

    if (ownerId && ownerId !== tapperId) {
      return answer("⛔ Run /steam to search your own games.", false);
    }
    const cbMsg = ctx.callbackQuery?.message;
    const chatId = cbMsg?.chat?.id;
    const msgId = cbMsg?.message_id;
    if (chatId === undefined || msgId === undefined || !appId) return answer();

    await answer("🎮 Loading Steam game...");
    const d = await fetchSteamAppDetails(appId);
    if (!d.ok) return;

    const caption = formatSteamCardHtml(d);
    const markup = { inline_keyboard: [[{ text: "🛒 Open on Steam", url: d.url }]] };
    const banner = d.headerImage ? await downloadVerifiedImage(d.headerImage) : null;

    if (banner?.buffer) {
      await ctx.telegram
        .sendPhoto(
          chatId,
          { source: banner.buffer, filename: `steam-${d.appId}.${banner.ext || "jpg"}` },
          {
            caption,
            parse_mode: "HTML",
            reply_markup: markup,
            reply_parameters: JSON.stringify({ message_id: msgId, allow_sending_without_reply: true }),
          },
        )
        .catch(() => {});
      return;
    }

    await ctx.telegram
      .sendMessage(chatId, caption, {
        parse_mode: "HTML",
        reply_markup: markup,
        reply_parameters: { message_id: msgId, allow_sending_without_reply: true },
      })
      .catch(() => {});
  }),
];
