import { createFileRoute } from "@tanstack/react-router";
import Game from "@/game/Game";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "סימולטור נהיגה בישראל" },
      { name: "description", content: "נהיגה ברכב מפורט בכבישים בסגנון ישראל, עם רמזורים, שלבי מסלול ורוורס בלחיצת בלם ארוכה." },
      { property: "og:title", content: "סימולטור נהיגה בישראל" },
      { property: "og:description", content: "נהיגה ברכב מפורט בכבישים בסגנון ישראל, עם רמזורים ושלבי מסלול." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Game,
});
