import { sidebar } from "vuepress-theme-hope";

export default sidebar({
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
