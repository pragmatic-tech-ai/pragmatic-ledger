/** Client ids from client names: lowercase letters, digits and dashes, at most 40 characters, numbered on collision
 *  (`acme`, `acme-2`, ...). The result always matches the contract's client id pattern. */
export class ClientIdAllocator
{
    public static readonly MaxBaseLength = 40
    private static readonly Fallback = 'client'
    private static readonly Separator = '-'
    private static readonly DecomposedForm = 'NFKD'
    private static readonly CombiningMarks = /[̀-ͯ]/g
    private static readonly NotAllowed = /[^a-z0-9]+/g
    private static readonly EdgeDashes = /^-+|-+$/g

    public static Base(name: string): string
    {
        const S = ClientIdAllocator
        const slug = name.normalize(S.DecomposedForm).replace(S.CombiningMarks, '').toLowerCase().replace(S.NotAllowed, S.Separator).replace(S.EdgeDashes, '')
        const capped = slug.slice(0, S.MaxBaseLength).replace(S.EdgeDashes, '')
        return capped.length === 0 ? S.Fallback : capped
    }

    /** The `attempt`-th candidate (1-based): the base itself, then `<base>-<attempt>`. */
    public static Candidate(base: string, attempt: number): string
    {
        return attempt <= 1 ? base : base + ClientIdAllocator.Separator + attempt
    }
}
