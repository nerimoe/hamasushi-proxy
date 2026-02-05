// worker.ts
export interface Env {
	ALLOWED_ORIGIN: string;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		// CORS 头
		const corsHeaders = {
			"Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
			"Access-Control-Allow-Methods": "POST, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type",
		};

		if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
		if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });

		try {
			const body: any = await request.json();
			const { url, method, headers, data } = body;

			// 构建请求给目标服务器
			const fetchOptions: RequestInit = {
				method: method || 'GET',
				headers: {
					...headers,
					"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
					// 必须保持 Referer，否则服务器会拒绝
					"Referer": headers?.Referer || "https://jp-hama-sushi.csfeedback.net",
					//"Origin": "https://jp-hama-sushi.csfeedback.net"
				},
				redirect: 'manual' // 我们手动处理重定向，为了抓取 Set-Cookie
			};

			if (data) {
				fetchOptions.body = data;
			}

			const response = await fetch(url, fetchOptions);

			// 获取 HTML 文本
			const htmlText = await response.text();

			// 获取 Cookies (Cloudflare Workers 特有 API: getSetCookie)
			// @ts-ignore
			const cookies = typeof response.headers.getSetCookie === 'function'
				? response.headers.getSetCookie()
				: [response.headers.get("Set-Cookie")];

			// 构造返回给前端的数据
			const result = {
				status: response.status,
				url: response.url, // 这一步可能因为 manual redirect 而不准，主要靠前端逻辑控制
				html: htmlText,
				set_cookie: cookies.flat().filter(Boolean),
				location: response.headers.get("Location") // 如果是 302 跳转
			};

			return new Response(JSON.stringify(result), {
				headers: { ...corsHeaders, "Content-Type": "application/json" }
			});

		} catch (e: any) {
			return new Response(JSON.stringify({ error: e.message }), {
				status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
			});
		}
	}
};