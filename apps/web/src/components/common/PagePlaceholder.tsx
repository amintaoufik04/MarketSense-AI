export default function PagePlaceholder({ eyebrow, title, description, items }: { eyebrow: string; title: string; description: string; items: string[] }) {
  return (
    <section className="panel placeholder-panel">
      <div className="section-head">
        <div>
          <div className="eyebrow small-eyebrow">{eyebrow}</div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <span className="placeholder-pill">Prochaine phase</span>
      </div>
      <div className="placeholder-grid">
        {items.map((item) => (
          <article key={item} className="placeholder-item">
            <div className="placeholder-dot" />
            <div>
              <b>{item}</b>
              <span>Cette section sera connectée aux données réelles dans une phase suivante.</span>
            </div>
          </article>
        ))}
      </div>
      <div className="placeholder-note">Aucune donnée réelle ni prédiction n'est générée dans cette phase de fondation frontend.</div>
    </section>
  );
}
