import { Link } from "react-router-dom";
import { ZOOM_GUIDE } from "@shared/zoomGuide";

export function ZoomGuide() {
  return (
    <article className="guide">
      <p className="eyebrow">Zoom</p>
      <h1>Use Vital Voice with Zoom</h1>
      <p className="lede">Two free setups. Listeners join on their phones and hear the language they pick.</p>
      {ZOOM_GUIDE.map((section) => (
        <section key={section.id} id={section.id} className="guide-card">
          <h2>{section.title}</h2>
          <p>{section.intro}</p>
          <ol>
            {section.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      ))}
      <div className="row">
        <Link className="btn primary" to="/host">
          Open the host page
        </Link>
        <Link className="btn ghost" to="/">
          Home
        </Link>
      </div>
    </article>
  );
}
