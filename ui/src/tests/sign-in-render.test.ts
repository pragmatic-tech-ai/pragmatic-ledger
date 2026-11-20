import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ContentPresenter, TextBlock } from '@pragmatic-tech-ai/mural/basic'
import { ContentControl } from '@pragmatic-tech-ai/mural/framework'
import { HeadlessTarget } from '@pragmatic-tech-ai/mural/visual-engine'
import type { Visual } from '@pragmatic-tech-ai/mural/runtime'
import { app as signIn } from '../sign-in.mu.js'

/** Mounts sign-in.mu on a headless target and looks through what it rendered. */
class Rendered
{
    private static readonly Width = 1024
    private static readonly Height = 768

    public static Mount(): Visual
    {
        const target = new HeadlessTarget(Rendered.Width, Rendered.Height)
        signIn.initialize(target as never)
        target.Flush()
        return signIn.Resources.Root as Visual
    }

    public static Texts(visual: Visual, found: string[] = []): string[]
    {
        if (visual instanceof TextBlock && typeof visual.Text === 'string' && visual.Text.length > 0)
        {
            found.push(visual.Text)
        }
        for (const child of Rendered.Children(visual))
        {
            Rendered.Texts(child, found)
        }
        return found
    }

    public static HasPresenter(visual: Visual): boolean
    {
        return visual instanceof ContentPresenter || Rendered.Children(visual).some(child => Rendered.HasPresenter(child))
    }

    private static Children(visual: Visual): readonly Visual[]
    {
        return (visual as unknown as { visualChildren: readonly Visual[] }).visualChildren
    }
}

describe('sign-in.mu renders through its ContentControl root (Mural 0.67.2)', () =>
{
    it('the root ContentControl gets its template and renders the sign-in page', () =>
    {
        const root = Rendered.Mount()
        assert.ok(root instanceof ContentControl)
        assert.ok(Rendered.HasPresenter(root), 'the root got its template (a ContentPresenter)')
        assert.ok(Rendered.Texts(root).length > 0, 'the sign-in page rendered text')
    })
})
