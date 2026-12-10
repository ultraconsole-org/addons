import { createRoot } from "react-dom/client";
import "./style.css";
import { setCtx, type Ctx } from "./ctx";
import { EventsPage } from "./Events";
import { HistoryPage } from "./History";

/** The panel calls mount with the container and the context; the returned function unmounts. */
export function mount(el: HTMLElement, c: Ctx) {
  setCtx(c);
  const root = createRoot(el);
  root.render(<div className="flex flex-col gap-5">{c.tab === "history" ? <HistoryPage /> : <EventsPage />}</div>);
  return () => root.unmount();
}
