// Whether the browser tab is hidden (another tab in front, the window minimised), and a way to hear it change. A poll
// that only matters on screen pauses while hidden.
export interface IPageVisibility
{
    readonly IsHidden: boolean
    // Calls `changed` on every visibility change; answers the function that stops listening.
    Watch(changed: () => void): () => void
}

// The browser's page visibility (document.visibilityState). Without a document (outside a browser) the page counts as
// shown and never changes.
export class DocumentVisibility implements IPageVisibility
{
    private static readonly HiddenState = 'hidden'
    private static readonly ChangeEvent = 'visibilitychange'

    public get IsHidden(): boolean
    {
        return typeof document !== 'undefined' && document.visibilityState === DocumentVisibility.HiddenState
    }

    public Watch(changed: () => void): () => void
    {
        if (typeof document === 'undefined')
        {
            return () => undefined
        }
        const listener = (): void => changed()
        document.addEventListener(DocumentVisibility.ChangeEvent, listener)
        return () => document.removeEventListener(DocumentVisibility.ChangeEvent, listener)
    }
}
