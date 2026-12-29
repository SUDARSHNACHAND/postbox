import { useEffect, useState } from "react";
import { PublicPostboxPage } from "./pages/PublicPostboxPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";

function parseRoute(pathname: string): { view: "public" | "admin"; slug: string } {
  if (pathname.startsWith("/admin")) {
    return { view: "admin", slug: "main" };
  }
  const m = pathname.match(/^\/b\/([a-zA-Z0-9_-]+)/);
  if (m) {
    return { view: "public", slug: m[1].toLowerCase() };
  }
  return { view: "public", slug: "main" };
}

export function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, "", to);
    }
    const next = parseRoute(to);
    setRoute(next);
    document.title =
      next.view === "admin"
        ? "Admin Vault · POST BOX"
        : "POST BOX · அஞ்சல் பெட்டி — New Year 2027";
  };

  if (route.view === "admin") {
    return <AdminDashboardPage onNavigatePublic={() => navigate("/")} />;
  }
  return (
    <PublicPostboxPage
      boxSlug={route.slug}
      onNavigateBox={(slug) => navigate(slug === "main" ? "/" : `/b/${slug}`)}
    />
  );
}
