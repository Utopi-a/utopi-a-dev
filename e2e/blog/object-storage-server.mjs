import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";

// S3 のうち、画像の保存に使う PUT・GET・DELETE だけを受ける。中身は終了と同時に消える
const objects = new Map();

createServer(async (request, response) => {
  const respond = ({ status, body }) => response.writeHead(status).end(body);
  const key = request.url;
  if (key === "/") return respond({ status: 200 });
  if (!request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) {
    return respond({ status: 403 });
  }
  switch (request.method) {
    case "PUT":
      objects.set(key, await buffer(request));
      return respond({ status: 200 });
    case "GET":
      return objects.has(key)
        ? respond({ status: 200, body: objects.get(key) })
        : respond({ status: 404 });
    case "DELETE":
      objects.delete(key);
      return respond({ status: 204 });
    default:
      return respond({ status: 405 });
  }
}).listen(Number(process.env.PORT), "127.0.0.1");
