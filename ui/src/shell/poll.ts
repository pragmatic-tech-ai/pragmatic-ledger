// Starts a repeating tick and answers the stop function. Pages and the header badge poll through this; tests pass a
// fake that fires on demand.
export type PollStart = (tick: () => void) => () => void

// The browser's poll: a setInterval every `ms`, cleared by the stop function.
export class IntervalPoll
{
    public static Every(ms: number): PollStart
    {
        return tick =>
        {
            const handle = setInterval(tick, ms)
            return () => clearInterval(handle)
        }
    }
}
