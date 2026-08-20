interface TourProps {
  shortcut: string;
  onNavigate: (tab: 'chats' | 'assistant' | 'general') => void;
}

export function Tour({ shortcut, onNavigate }: TourProps) {
  const keys = shortcut.split('+').filter(Boolean);

  return (
    <section className="tour">
      <header className="tour-head">
        <div>
          <h2 className="tour-heading">How Flicky works</h2>
          <p className="tour-sub">Four things to know. Takes about thirty seconds.</p>
        </div>
      </header>

      <ol className="tour-steps">
        <li className="tour-step">
          <div className="tour-num">01</div>
          <div className="tour-body">
            <h3>Press the shortcut, type your question.</h3>
            <p>
              Press{' '}
              {keys.map((k, i) => (
                <span key={`${k}-${i}`}>
                  <kbd>{k}</kbd>
                  {i < keys.length - 1 && <span className="plus">+</span>}
                </span>
              ))}{' '}
              from anywhere to bring up Flicky, then ask what you need to do — &quot;how do I log this
              call&quot;, &quot;where do I set the deal stage&quot;.
            </p>
          </div>
        </li>

        <li className="tour-step">
          <div className="tour-num">02</div>
          <div className="tour-body">
            <h3>Flicky sees your screen.</h3>
            <p>
              A screenshot of every display is captured with each question, so answers reference the
              actual CRM, ticket queue, or portal in front of you — not a generic manual.
            </p>
          </div>
        </li>

        <li className="tour-step">
          <div className="tour-num">03</div>
          <div className="tour-body">
            <h3>You get steps, not a wall of text.</h3>
            <p>
              One instruction at a time in the floating window, with the blue pointer flying to the
              button it means. Press <kbd>Next</kbd> when you&apos;ve done it — nothing advances on a
              timer. If a step&apos;s target isn&apos;t on screen yet, the text still tells you what to do.
            </p>
          </div>
        </li>

        <li className="tour-step">
          <div className="tour-num">04</div>
          <div className="tour-body">
            <h3>Everything stays local.</h3>
            <p>
              Questions, answers, and your key live on this machine — never uploaded to our
              servers.{' '}
              <button className="link" onClick={() => onNavigate('chats')}>
                Open Ask →
              </button>
            </p>
          </div>
        </li>
      </ol>
    </section>
  );
}
