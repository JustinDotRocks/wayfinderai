import { useState } from 'react'
import { HistoryScreen } from './HistoryScreen.tsx'
import { PlanTripScreen } from './PlanTripScreen.tsx'
import './App.css'

type Screen = 'plan' | 'history'

function App() {
  const [screen, setScreen] = useState<Screen>('plan')

  return (
    <div className="app-shell">
      <header className="app-header">
        <p className="app-title">WayfinderAI</p>
        <nav className="app-nav" aria-label="Main">
          <button
            type="button"
            className={
              screen === 'plan'
                ? 'app-nav-button is-active'
                : 'app-nav-button'
            }
            onClick={() => setScreen('plan')}
          >
            Plan a trip
          </button>
          <button
            type="button"
            className={
              screen === 'history'
                ? 'app-nav-button is-active'
                : 'app-nav-button'
            }
            onClick={() => setScreen('history')}
          >
            History
          </button>
        </nav>
      </header>
      {screen === 'plan' ? <PlanTripScreen /> : <HistoryScreen />}
    </div>
  )
}

export default App
