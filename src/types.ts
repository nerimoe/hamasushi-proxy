// types.ts

export interface ProcessResult {
    status: 'running' | 'done' | 'error';
    message: string;        // 用于前端显示的日志
    next_url?: string;      // 下一步要访问的 URL
    cookies?: string;       // 需要在客户端保存并回传的 Cookie 字符串
    form_data?: any;        // 下一步提交的表单数据
    image_base64?: string;  // 最终的优惠券图片
}

export interface ApiPayload {
    target_url: string;
    current_cookies?: string;
    last_form_data?: any;
}