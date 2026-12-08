import { Brand } from '../components/brand';
import { Icon } from '../components/icons';
import { GpuFigure } from '../components/gpu-figure';
import { MethodDemo } from '../components/method-demo';
import { RateChart } from '../components/rate-chart';
import { Simulator } from '../components/simulator';
import { example, formatUsd, simulate } from '../lib/simulation';

function HeroScenario() {
  return <figure className="hero-scenario" aria-labelledby="hero-scenario-title">
    <figcaption className="hero-scenario-title">
      <strong id="hero-scenario-title">H100 price comparison</strong>
    </figcaption>
    <RateChart scenario={example} ready revision={0} />
  </figure>;
}

function HeroStage() {
  const { result } = simulate(example);

  return <div className="hero-stage page-width">
    <div className="hero-stage-grid" aria-hidden="true" />
    <GpuFigure />
    {result && <div className="hero-scenario-result">
      <span>Example bill change</span>
      <strong>{formatUsd(result.billChange, true)}</strong>
      <small>{example.hours} GPU-hours</small>
    </div>}
    <HeroScenario />
  </div>;
}

export default function Home() {
  return (
    <div className="home">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header" id="top">
        <div className="header-inner page-width">
          <Brand href="#top" />
          <nav aria-label="Main navigation">
            <a href="#simulator">Simulator</a>
            <a href="#how-it-works">How it works</a>
            <a href="/ram/">RAM anatomy</a>
          </nav>
          <a className="button button-outline header-action" href="/dashboard/">Open dashboard <Icon name="diagonal" /></a>
        </div>
      </header>
      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy page-width">
            <h1 id="hero-title">See how GPU prices<br className="hero-break" /> affect your bill.</h1>
            <p>Model a change in H100 rental rates and see how much an index hedge could offset.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#simulator">Simulate your bill <Icon name="diagonal" /></a>
              <a className="button button-outline" href="#how-it-works">How it works</a>
            </div>
            <div className="hero-wallet-note"><Icon name="check" /> No wallet needed</div>
          </div>
          <HeroStage />
        </section>

        <section className="simulation-section content-width" id="simulator" aria-labelledby="simulator-title">
          <Simulator />
        </section>

        <section className="method-section" id="how-it-works" aria-labelledby="method-title">
          <svg className="method-contours" viewBox="0 0 1000 500" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
            <path d="M351 540c27-95 75-138 144-140 81-2 112-74 186-91 52-12 103 17 153-29 40-37 78-118 186-146M390 535c34-75 69-110 133-112 77-2 103-64 169-76 57-10 110 18 161-32 55-54 83-102 179-131M431 532c28-53 62-76 113-83 58-8 107-58 159-66 66-10 108 15 161-31 55-47 92-99 168-124M476 530c20-35 54-50 91-58 58-13 99-52 147-59 51-7 115 12 167-30 57-47 86-82 155-108M524 533c40-33 72-34 116-60 36-22 62-32 93-33 58-2 113 12 164-29 44-35 79-67 136-91M649 515c33-21 57-43 94-46 48-4 115 10 163-26 55-41 84-61 129-75M746 515c55-26 121-4 178-36 44-25 72-42 114-63" />
          </svg>
          <div className="method-inner content-width">
            <div className="method-intro">
              <h2 id="method-title">How it works</h2>
              <p>Your rental bill follows your provider’s rate. A hedge follows the H100 reference index. The two prices can move by different amounts.</p>
              <a className="button method-cta" href="#simulator">Run your scenario <Icon name="diagonal" /></a>
            </div>
            <MethodDemo />
            <p className="method-disclosure">Hedges can incur fees, funding costs, and liquidation. GPU rental is separate.</p>
          </div>
        </section>
      </main>
      <footer className="footer page-width">
        <Brand href="#top" />
        <div className="footer-links">
          <a className="link-plain" href="/ram/">RAM anatomy</a>
          <a className="link-plain" href="#top">Back to top <Icon name="diagonal" /></a>
        </div>
      </footer>
    </div>
  );
}
