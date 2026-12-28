// Template (packages/domain/test/Page.test.ts). The first test holds for every list endpoint the
// API gets later: one that answers a list whole fails until it pages or says why it is bounded.
import { Array, Context, Effect, Option, Schema, SchemaAST } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { describe, expect, it } from "vitest";
import { Api } from "../src/Api";
import { BoundedList, cutPage, pageOf, pageQuery, PageSize } from "../src/Page";

/** Whether a value of `ast` carries a list of any length with no `next` beside it. */
const carriesWholeList = (ast: SchemaAST.AST): boolean => {
  if (SchemaAST.isArrays(ast)) {
    return ast.rest.length > 0;
  }

  if (SchemaAST.isUnion(ast)) {
    return Array.some(ast.types, carriesWholeList);
  }

  return (
    SchemaAST.isObjects(ast) &&
    !Array.some(ast.propertySignatures, ({ name }) => name === "next") &&
    Array.some(ast.propertySignatures, ({ type }) => carriesWholeList(type))
  );
};

/** The endpoints of `api` that answer a list whole and do not say why it is bounded. */
const wholeLists = <Id extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<Id, Groups>,
): ReadonlyArray<string> => {
  const found: Array<string> = [];

  HttpApi.reflect(api, {
    onGroup: () => undefined,
    onEndpoint: ({ endpoint, mergedAnnotations, successes }) => {
      const answers = Array.flatten(Array.fromIterable(successes.values()));

      if (
        mergedAnnotations.pipe(Context.get(BoundedList), Option.isNone) &&
        Array.some(answers, ({ ast }) =>
          carriesWholeList(SchemaAST.toType(ast)),
        )
      ) {
        found.push(`${endpoint.method} ${endpoint.path}`);
      }
    },
  });

  return found;
};

const Position = Schema.Struct({ day: Schema.String, id: Schema.String });

const Row = Schema.Struct({
  day: Schema.String,
  id: Schema.String,
  tags: Schema.Array(Schema.String),
});

const RowPage = pageOf(Row, Position);

describe("lists of the API", () => {
  it("no endpoint answers a list that can grow whole", () => {
    expect(wholeLists(Api)).toEqual([]);
  });

  it("finds a bare list and a wrapped one, not a page or a bounded one", () => {
    const Lists = HttpApi.make("Lists").add(
      HttpApiGroup.make("rows")
        .add(
          HttpApiEndpoint.get("bare", "/bare", { success: Schema.Array(Row) }),
        )
        .add(
          HttpApiEndpoint.get("wrapped", "/wrapped", {
            success: Schema.Struct({ rows: Schema.Array(Row) }),
          }),
        )
        .add(
          HttpApiEndpoint.get("paged", "/paged", {
            query: pageQuery(Position),
            success: RowPage,
          }),
        )
        .add(
          HttpApiEndpoint.get("months", "/months", {
            success: Schema.Array(Schema.String),
          }).annotate(BoundedList, Option.some("the 12 months of a year")),
        ),
    );

    expect(wholeLists(Lists)).toEqual(["GET /bare", "GET /wrapped"]);
  });
});

describe("cutPage", () => {
  const rows = Array.map(["c", "b", "a"], (id) => ({
    day: "2026-01-01",
    id,
    tags: [],
  }));

  const positionOf = ({ day, id }: typeof Row.Type) => ({ day, id });

  it("says where the next page starts while there are more rows", () => {
    expect(cutPage(rows, PageSize.make(2), positionOf)).toEqual({
      items: Array.take(rows, 2),
      next: Option.some({ day: "2026-01-01", id: "b" }),
    });
  });

  it("ends on a last page that is exactly full", () => {
    expect(cutPage(rows, PageSize.make(3), positionOf)).toEqual({
      items: rows,
      next: Option.none(),
    });
  });

  it("carries the cursor through the wire", () => {
    const page = cutPage(rows, PageSize.make(2), positionOf);

    const back = Schema.encodeEffect(RowPage)(page).pipe(
      Effect.flatMap(Schema.decodeEffect(RowPage)),
    );

    return expect(Effect.runPromise(back)).resolves.toEqual(page);
  });

  it("refuses a cursor it did not write", () => {
    const page = Schema.decodeOption(RowPage)({ items: [], next: "2" });

    expect(page).toEqual(Option.none());
  });
});
