import { sidebar } from "vuepress-theme-hope";

export default sidebar({
  "/posts/mac-network/": [
    "",
    "01-baseline",
    "02-system",
    "03-chain",
    "04-verge",
    "05-rules",
    "06-leaks",
    "07-guard",
    "08-recovery",
  ],
  "/posts/windows-network/": [
    "",
    "01-build",
    "02-routing",
    "03-scripting",
    "04-replace",
    "05-guard",
    "06-debug",
  ],
  "/posts/": ["", { text: "全部文章", children: "structure" }],
});
