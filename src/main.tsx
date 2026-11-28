import React from "react";
import { createRoot } from "react-dom/client";
import { App, ErrorBoundary } from "./App";
import { EmbedRoot } from "./viz/EmbedRoot";
import { loadAll } from "./lib/load";
import { initGeo } from "./lib/geo";
import { Snapshot } from "./lib/types";
import "./styles.css";

const el = document.getElementById("root")!;
const root = createRoot(el);

function Status({ text, error, retry }: { text: string; error?: boolean; retry?: () => void }) {
  return (
    <div className="boot" role={error ? "alert" : "status"}>
      <p className="kicker">Проєкти Київщини · дані DREAM</p>
      <p className={error ? "boot-err" : ""}>{text}</p>
      {retry && <button type="button" className="btn btn-primary" onClick={retry}>Спробувати ще раз</button>}
    </div>
  );
}

// #embed-… — режим вбудовування: лише один компонент, без меню сайту
function Root({ snapshots }: { snapshots: Snapshot[] }) {
  const [embed, setEmbed] = React.useState(() => location.hash.startsWith("#embed-"));
  React.useEffect(() => {
    const on = () => setEmbed(location.hash.startsWith("#embed-"));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return embed ? <EmbedRoot snapshots={snapshots} /> : <App snapshots={snapshots} />;
}

async function boot() {
  root.render(<Status text="Завантажуємо дані…" />);
  try {
    const { snapshots, geo } = await loadAll((t) => root.render(<Status text={t} />));
    initGeo(geo);
    root.render(
      <ErrorBoundary>
        <Root snapshots={snapshots} />
      </ErrorBoundary>,
    );
  } catch (e: any) {
    root.render(<Status error text={`Не вдалося завантажити дані. ${e?.message || ""} Перевірте з’єднання з інтернетом і спробуйте ще раз.`} retry={boot} />);
  }
}
boot();
