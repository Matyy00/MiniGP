/**
 * Tytuł gry jako zwykły tekst (bez rysowanych liter w SVG).
 * Skala opiera się na zmiennej --mark z title.css, więc wpasowuje się
 * w ten sam układ co wcześniej, ale wygląda jak prawdziwy nagłówek.
 */
export function Wordmark() {
  return (
    <h1 className="gp-wordmark">
      <span className="wordmark-main">
        Mini<i>GP</i>
      </span>
      <span className="wordmark-sub">Turbo Grand Prix</span>
    </h1>
  );
}
