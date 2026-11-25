import { searchStock, type Shape } from "@/lib/stock";

const SHAPES = new Set(["any", "vertical", "square", "horizontal"]);

// Search Pexels and Pixabay. ?q=&shape=any|vertical|square|horizontal&page=
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (!q) return Response.json({ results: [], sources: {}, errors: [] });
  const shape = (SHAPES.has(params.get("shape") ?? "") ? params.get("shape") : "any") as Shape;
  const page = Math.min(Math.max(Number(params.get("page")) || 1, 1), 20);
  return Response.json(await searchStock(q, shape, page));
}
