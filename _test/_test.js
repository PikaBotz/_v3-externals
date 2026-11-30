// "for:anya.v3:all@>=3.0.1"

import { cmd } from "#lib/index.js";
import { getSecretMessage, calculateMath } from "../../shared/_test.helper.js";

export const install = {
  module: "test-package-v2",
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/_test.helper.js",
      path: "plugins/shared/_test.helper.js",
      force: true,
    },
  ],
};

export default [
  cmd(
    {
      name: "testexternal",
      category: "owner",
      desc: "Tests shared dependency installation and subpath imports.",
      react: "🔗",
    },
    async (_c, msg) => {
      const msg1 = getSecretMessage();
      const msg2 = calculateMath(10, 50);
      return msg.reply(`${msg1}\n\n${msg2}`);
    },
  ),
];
