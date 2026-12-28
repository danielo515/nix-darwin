// Template (packages/domain/src/Page.ts): a list read from the server in pages (references/lists.md).
// The endpoint takes `pageQuery(Position)` and answers `pageOf(Item, Position)`; the handler reads
// `size + 1` rows after the cursor and cuts them with `cutPage`. `Page.test.ts` fails on an endpoint
// that answers a list whole.
import { Array, Context, Option, Schema } from "effect";

/** The most rows one answer carries, whatever the client asks for. */
export const maxPageSize = 100;

export const PageSize = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: maxPageSize }),
).pipe(Schema.brand("PageSize"));

export type PageSize = typeof PageSize.Type;

/** What a client that names no size gets. */
export const defaultPageSize = PageSize.make(50);

/**
 * Where a page ends: the sort values of its last row, with its id last so that no two rows tie.
 * On the wire it is opaque text; one that does not decode is refused, never read as «from the
 * start».
 */
const cursorOf = <Position extends Schema.Constraint>(position: Position) =>
  Schema.StringFromBase64Url.pipe(
    Schema.decodeTo(Schema.fromJsonString(position)),
  );

/** The query parameters of a list: `?size=50&after=…`. */
export const pageQuery = <Position extends Schema.Constraint>(
  position: Position,
) => ({
  size: Schema.optionalKey(
    Schema.FiniteFromString.pipe(Schema.decodeTo(PageSize)),
  ),
  after: Schema.optionalKey(cursorOf(position)),
});

/** One page of a list; `next` is where the following one starts, `null` on the wire at the end. */
export const pageOf = <
  Item extends Schema.Constraint,
  Position extends Schema.Constraint,
>(
  item: Item,
  position: Position,
) =>
  Schema.Struct({
    items: Schema.Array(item),
    next: Schema.OptionFromNullOr(cursorOf(position)),
  });

/** The page in `rows`, read with one more than `size` to know whether there are more. */
export const cutPage = <Row, Position>(
  rows: ReadonlyArray<Row>,
  size: PageSize,
  positionOf: (row: Row) => Position,
) => {
  const items = Array.take(rows, size);

  return {
    items,
    next:
      rows.length > size
        ? Option.map(Array.last(items), positionOf)
        : Option.none<Position>(),
  };
};

/**
 * On an endpoint whose list cannot grow with the data: why, with its maximum
 * (`.annotate(BoundedList, Option.some("the 12 months of a year"))`).
 */
export const BoundedList = Context.Reference<Option.Option<string>>(
  "@repo/domain/Page/BoundedList",
  { defaultValue: Option.none },
);
