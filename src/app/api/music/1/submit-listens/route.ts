import { submitListens } from "@/features/music/submit-listens/submit-listens";

export async function POST(request: Request) {
  return submitListens({ request });
}
