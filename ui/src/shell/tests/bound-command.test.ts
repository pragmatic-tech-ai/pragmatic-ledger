import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { BoundCommand } from '../bound-command.js'

/** A RelayCommand that tells how many listen to it. */
class CountedCommand extends RelayCommand
{
    public get Listeners(): number
    {
        return this._listenerCount()
    }
}

describe('BoundCommand', () =>
{
    it('runs and asks the inner command with its fixed parameter', () =>
    {
        const seen: unknown[] = []
        const row = { Id: 'r1' }
        const bound = new BoundCommand(new RelayCommand(p => seen.push(p), p => p === row), row)
        assert.equal(bound.CanExecute(), true)
        bound.Execute()
        assert.deepEqual(seen, [row])
        assert.equal(new BoundCommand(new RelayCommand(() => undefined, () => false), row).CanExecute(), false)
    })

    it('relays the inner CanExecuteChanged to its own listeners, and lets go of the inner once it has none', () =>
    {
        let enabled = false
        const inner = new CountedCommand(() => undefined, () => enabled)
        const bound = new BoundCommand(inner, 'row')
        let raised = 0
        const listener = (): void => { raised++ }
        bound.AddCanExecuteChangedListener(listener)
        assert.equal(inner.Listeners, 1)
        enabled = true
        inner.RaiseCanExecuteChanged()
        assert.equal(raised, 1)
        assert.equal(bound.CanExecute(), true)
        bound.RemoveCanExecuteChangedListener(listener)
        inner.RaiseCanExecuteChanged()
        assert.equal(raised, 1)
        assert.equal(inner.Listeners, 0, 'no listener left on the inner command')
    })
})
