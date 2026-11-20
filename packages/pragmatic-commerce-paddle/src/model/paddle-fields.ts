import { PaddleReference } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { PaddleDataError } from '../errors/paddle-event-error.js'

/** Reads the members of one Paddle JSON object. Paddle adds members freely, so unknown members are ignored; members
 *  read are checked (ids against PaddleReference.IdPattern, urls https and bounded, timestamps RFC 3339). Every
 *  refusal is a PaddleDataError naming the member path, never the value. */
export class PaddleFields
{
    private static readonly RootPath = 'data'
    private static readonly Separator = '.'
    private static readonly TimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

    private constructor(private readonly record: Readonly<Record<string, unknown>>, private readonly path: string)
    {
    }

    public static Of(value: unknown, path: string = PaddleFields.RootPath): PaddleFields
    {
        if (!PaddleFields.IsObject(value))
        {
            throw new PaddleDataError(path)
        }
        return new PaddleFields(value, path)
    }

    public static IsObject(value: unknown): value is Readonly<Record<string, unknown>>
    {
        return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    public String(name: string): string
    {
        const value = this.record[name]
        if (typeof value !== 'string' || value.length === 0)
        {
            throw this.Refuse(name)
        }
        return value
    }

    public Id(name: string): string
    {
        const value = this.String(name)
        if (!PaddleReference.IdPattern.test(value))
        {
            throw this.Refuse(name)
        }
        return value
    }

    /** A nullable id: missing or null reads as null. */
    public NullableId(name: string): string | null
    {
        return this.IsAbsent(name) ? null : this.Id(name)
    }

    public NullableUrl(name: string): string | null
    {
        if (this.IsAbsent(name))
        {
            return null
        }
        const value = this.String(name)
        if (value.length > PaddleReference.MaxUrlLength || !PaddleReference.UrlPattern.test(value))
        {
            throw this.Refuse(name)
        }
        return value
    }

    public Timestamp(name: string): Date
    {
        const value = this.String(name)
        const time = PaddleFields.TimestampPattern.test(value) ? Date.parse(value) : Number.NaN
        if (Number.isNaN(time))
        {
            throw this.Refuse(name)
        }
        return new Date(time)
    }

    public NullableTimestamp(name: string): Date | null
    {
        return this.IsAbsent(name) ? null : this.Timestamp(name)
    }

    public Enum<T extends string>(name: string, values: readonly T[]): T
    {
        const value = this.String(name)
        const known = values.find(candidate => candidate === value)
        if (known === undefined)
        {
            throw this.Refuse(name)
        }
        return known
    }

    public Object(name: string): PaddleFields
    {
        return PaddleFields.Of(this.record[name], this.PathOf(name))
    }

    public NullableObject(name: string): PaddleFields | null
    {
        return this.IsAbsent(name) ? null : PaddleFields.Of(this.record[name], this.PathOf(name))
    }

    public Objects(name: string): readonly PaddleFields[]
    {
        const value = this.record[name]
        if (!Array.isArray(value))
        {
            throw this.Refuse(name)
        }
        return value.map((item: unknown, index: number) => PaddleFields.Of(item, this.PathOf(name) + PaddleFields.Separator + index))
    }

    /** A Paddle `custom_data` object: its string values only (other values are skipped); missing or null is empty. */
    public StringMap(name: string): ReadonlyMap<string, string>
    {
        const map = new Map<string, string>()
        const fields = this.NullableObject(name)
        if (fields !== null)
        {
            for (const [key, value] of Object.entries(fields.record))
            {
                if (typeof value === 'string')
                {
                    map.set(key, value)
                }
            }
        }
        return map
    }

    private IsAbsent(name: string): boolean
    {
        return this.record[name] === undefined || this.record[name] === null
    }

    private PathOf(name: string): string
    {
        return this.path + PaddleFields.Separator + name
    }

    private Refuse(name: string): PaddleDataError
    {
        return new PaddleDataError(this.PathOf(name))
    }
}
