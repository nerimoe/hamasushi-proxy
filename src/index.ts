// worker.ts

export interface Env {
	ALLOWED_ORIGIN: string;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		// ---------------- CORS 设置 ----------------
		const corsHeaders = {
			"Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
			"Access-Control-Allow-Methods": "POST, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type",
		};

		if (request.method === "OPTIONS") {
			return new Response(null, { headers: corsHeaders });
		}

		if (request.method !== "POST") {
			return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
		}

		try {
			const body: any = await request.json();
			const { target_url, current_cookies, last_form_data } = body;

			if (!target_url) {
				throw new Error("Target URL is required");
			}

			// ---------------- 1. 构建请求 ----------------
			// 保持与之前一致的伪装头
			const headers: Record<string, string> = {
				"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
				"Origin": "https://jp-hama-sushi.csfeedback.net",
				"Referer": target_url
			};

			if (current_cookies) {
				headers["Cookie"] = current_cookies;
			}

			let resp: Response;

			// 判断是 POST (答题) 还是 GET (初始访问)
			if (last_form_data) {
				const params = new URLSearchParams();
				for (const key in last_form_data) {
					const val = last_form_data[key];
					if (Array.isArray(val)) {
						val.forEach(v => params.append(key, v));
					} else {
						params.append(key, val);
					}
				}

				resp = await fetch(target_url, {
					method: "POST",
					headers: {
						...headers,
						"Content-Type": "application/x-www-form-urlencoded",
					},
					body: params
				});
			} else {
				resp = await fetch(target_url, {
					method: "GET",
					headers: headers
				});
			}

			// ---------------- 2. 处理 Cookie ----------------
			let newCookies = current_cookies || "";
			const setCookieHeader = resp.headers.get("Set-Cookie");
			if (setCookieHeader) {
				newCookies = mergeCookies(newCookies, setCookieHeader);
			}

			const html = await resp.text();
			const currentUrl = resp.url;

			// ---------------- 3. 解析 HTML 与 逻辑判断 ----------------

			const result: any = {
				status: 'running',
				message: '',
				cookies: newCookies,
				next_url: currentUrl,
				form_data: null
			};

			const modeValue = extractInputValue(html, 'mode');
			const hasQInputs = html.includes('name="q[]');
			// 简单的结束页面判定
			const isFinishPage = html.includes('number_wrap') || html.includes('/coupon/');

			// --- 情况 A: 初始页面 (Init) ---
			if (modeValue === 'init') {
				result.message = ">>> [初期化] アンケートを開始します...";
				const formData = extractAllInputs(html);
				formData['agree'] = 'on';
				result.form_data = formData;
			}

			// --- 情况 B: 答题页面 ---
			else if (hasQInputs) {
				const pageTitleMatch = html.match(/class="question_title"[^>]*>([\s\S]*?)<\/p>/);
				const pageTitle = pageTitleMatch ? pageTitleMatch[1].replace(/<[^>]+>/g, '').trim() : "Q";

				result.message = `>>> [回答中] ${pageTitle.substring(0, 15)}...`;

				const formData = extractAllInputs(html);

				// 自动填写逻辑
				const qIdRegex = /value="(\d+)" name="q\[\]"/g;
				let match;
				while ((match = qIdRegex.exec(html)) !== null) {
					const qId = match[1];
					const inputPrefix = `q_${qId}`;

					if (html.includes(`name="${inputPrefix}" type="radio"`)) {
						const valMatch = new RegExp(`name="${inputPrefix}"[^>]*value="([^"]+)"`).exec(html);
						if (valMatch) formData[inputPrefix] = valMatch[1];
					}
					else if (html.includes(`name="${inputPrefix}`)) {
						const cbMatch = new RegExp(`name="${inputPrefix}[^"]*"[^>]*value="([^"]+)"`).exec(html);
						if (cbMatch) {
							const nameMatch = new RegExp(`name="(${inputPrefix}[^"]*)"`).exec(cbMatch[0]);
							if (nameMatch) formData[nameMatch[1]] = cbMatch[1];
						}
					}
				}
				result.form_data = formData;
			}

			// --- 情况 C: 结束页面 (Coupon) ---
			else if (isFinishPage) {
				// 不需要提取图片，直接标记完成
				result.message = ">>> [完了] 全ての回答が完了しました。";
				result.status = 'done';
			}

			// --- 其他情况 ---
			else {
				result.message = ">>> [処理中] 次のページへ...";
				const formData = extractAllInputs(html);
				if (Object.keys(formData).length > 0) {
					result.form_data = formData;
				} else {
					result.status = 'error';
					result.message = "ページ解析エラー：不明なページ形式です。";
				}
			}

			return new Response(JSON.stringify(result), {
				headers: { ...corsHeaders, "Content-Type": "application/json" }
			});

		} catch (error: any) {
			return new Response(JSON.stringify({ status: 'error', message: error.message }), {
				status: 500,
				headers: { ...corsHeaders, "Content-Type": "application/json" },
			});
		}
	},
};

// --- 辅助函数 ---

function extractInputValue(html: string, name: string): string | null {
	const regex = new RegExp(`name="${name}"[^>]*value="([^"]*)"`);
	const match = html.match(regex);
	return match ? match[1] : null;
}

function extractAllInputs(html: string): Record<string, any> {
	const data: Record<string, any> = {};
	const inputRegex = /<input[^>]+>/g;
	let match;
	while ((match = inputRegex.exec(html)) !== null) {
		const tag = match[0];
		const name = tag.match(/name="([^"]+)"/)?.[1];
		const value = tag.match(/value="([^"]*)"/)?.[1] || "";
		const type = tag.match(/type="([^"]+)"/)?.[1];

		if (name && type !== 'radio' && type !== 'checkbox' && type !== 'image' && type !== 'button') {
			data[name] = value;
		}
	}
	return data;
}

function mergeCookies(oldCookies: string, newSetCookie: string): string {
	const cookies = new Map();
	oldCookies.split(';').forEach(c => {
		const [k, v] = c.trim().split('=');
		if (k) cookies.set(k, v);
	});
	const parts = newSetCookie.split(/,(?=\s*[^;]+=[^;]+)/);
	parts.forEach(part => {
		const firstPart = part.split(';')[0].trim();
		const [k, v] = firstPart.split('=');
		if (k) cookies.set(k, v);
	});
	return Array.from(cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}