import { useState } from 'react'
import { HistoryScreen } from './HistoryScreen.tsx'
import { PlanTripScreen } from './PlanTripScreen.tsx'
import './App.css'

type Screen = 'plan' | 'history'

function App() {
  const [screen, setScreen] = useState<Screen>('plan')

  return (
    <>
      <nav className="app-nav" aria-label="Main">
        <button type="button" onClick={() => setScreen('plan')}>
          Plan a trip
        </button>
        <button type="button" onClick={() => setScreen('history')}>
          History
        </button>
      </nav>
      {screen === 'plan' ? <PlanTripScreen /> : <HistoryScreen />}
    </>
  )
}

export default App
