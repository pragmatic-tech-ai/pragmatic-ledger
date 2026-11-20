/** Runs async work one at a time, in the order it was queued; a failure fails only its own work. */
export class SerialQueue
{
    private tail: Promise<unknown> = Promise.resolve()

    public Run<T>(work: () => Promise<T>): Promise<T>
    {
        const next = this.tail.then(work, work)
        this.tail = next.catch(() => undefined)
        return next
    }
}
