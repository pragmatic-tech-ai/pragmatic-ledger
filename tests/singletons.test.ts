import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Finds every installed copy of a package under the repository's node_modules trees. */
class InstalledCopies
{
    private static readonly Root = fileURLToPath(new URL('..', import.meta.url))
    private static readonly Modules = 'node_modules'
    private static readonly Manifest = 'package.json'

    public static Of(scope: string, name: string): string[]
    {
        const found: string[] = []
        InstalledCopies.Walk(join(InstalledCopies.Root, InstalledCopies.Modules), scope, name, found, 0)
        for (const workspace of ['server', 'ui', join('packages', 'pragmatic-commerce-paddle')])
        {
            InstalledCopies.Walk(join(InstalledCopies.Root, workspace, InstalledCopies.Modules), scope, name, found, 0)
        }
        return found
    }

    private static Walk(modules: string, scope: string, name: string, found: string[], depth: number): void
    {
        if (depth > 8 || !existsSync(modules))
        {
            return
        }
        const candidate = join(modules, scope, name)
        if (existsSync(join(candidate, InstalledCopies.Manifest)))
        {
            found.push(candidate)
        }
        for (const entry of readdirSync(modules, { withFileTypes: true }))
        {
            if (!entry.isDirectory() || entry.name.startsWith('.'))
            {
                continue
            }
            const packages = entry.name.startsWith('@') ? readdirSync(join(modules, entry.name), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => join(modules, entry.name, d.name)) : [join(modules, entry.name)]
            for (const pkg of packages)
            {
                InstalledCopies.Walk(join(pkg, InstalledCopies.Modules), scope, name, found, depth + 1)
            }
        }
    }
}

describe('singletons', () =>
{
    // Module-level registries (todl-runtime's service keys, mural's ThemeManager / Application) break with two copies.
    for (const name of ['todl-runtime', 'mural', 'todl'])
    {
        it('exactly one installed copy of @pragmatic-tech-ai/' + name, () =>
        {
            const copies = InstalledCopies.Of('@pragmatic-tech-ai', name)
            assert.equal(copies.length, 1, copies.join('\n'))
        })
    }
})
