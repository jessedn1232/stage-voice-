import { useState } from "react";
import { DEFAULT_GLOSSARY, normalizeGlossary } from "@shared/glossary";

export function GlossaryEditor({
  terms,
  onChange,
}: {
  terms: string[];
  onChange: (terms: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  return (
    <section className="glossary">
      <header>
        <h2>Glossary</h2>
        <p>Brand terms stay spelled exactly as written.</p>
      </header>
      <ul className="chips">
        {terms.map((term) => (
          <li key={term}>
            <span>{term}</span>
            <button type="button" aria-label={`Remove ${term}`} onClick={() => onChange(terms.filter((item) => item !== term))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <form
        className="glossary-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          onChange(normalizeGlossary([...terms, draft]));
          setDraft("");
        }}
      >
        <input
          data-testid="glossary-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Add a term"
          maxLength={48}
          aria-label="Add a glossary term"
        />
        <button type="submit" className="btn ghost">
          Add
        </button>
      </form>
      <button type="button" className="textish" onClick={() => onChange([...DEFAULT_GLOSSARY])}>
        Reset Vital Health Terms
      </button>
    </section>
  );
}
