import { useEffect, useRef, useState } from 'react'
import { SimulationPool } from './engine/pool.ts'
import type { SimInput, SimResult } from './engine/types.ts'

/**
 * Re-runs whenever the input changes. While a run is in flight only the newest input is
 * kept, so dragging a slider never builds up a queue.
 */
export function useSimulation(input: SimInput | null) {
  const [result, setResult] = useState<SimResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const engine = useRef<{ submit: (i: SimInput) => void } | null>(null)

  useEffect(() => {
    if (!crossOriginIsolated) {
      setError('The simulation cannot start here. Open the page over HTTPS or at localhost, in a current browser.')
      return
    }
    const pool = new SimulationPool()
    let pending: SimInput | null = null
    let busy = false
    let disposed = false
    const drain = async () => {
      if (busy) return
      busy = true
      while (pending && !disposed) {
        const next = pending
        pending = null
        try {
          const r = await pool.run(next)
          if (disposed) return
          setResult(r)
          setError(null)
        } catch (e) {
          if (!disposed) setError(e instanceof Error ? e.message : String(e))
        }
      }
      busy = false
    }
    engine.current = {
      submit: (i) => {
        pending = i
        void drain()
      },
    }
    return () => {
      disposed = true
      engine.current = null
      pool.dispose()
    }
  }, [])

  const key = JSON.stringify(input)
  useEffect(() => {
    if (input) engine.current?.submit(input)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the content of `input`
  }, [key])

  return { result, error }
}
