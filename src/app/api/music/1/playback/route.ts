import { submitPlayback } from "@/features/music/submit-listens/submit-playback";

export async function POST(request: Request) {
  return submitPlayback({ request });
}
