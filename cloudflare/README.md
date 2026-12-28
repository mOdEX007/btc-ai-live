# 模拟盘定时触发

仅在尚未配置外部触发时使用。保留 GitHub 内置定时作为备用。无需交易所密钥。

1. Cloudflare Workers & Pages 新建独立 Worker，粘贴同目录 worker.js 并部署。访问网页返回 404 是预期行为，网页不能触发扫描。
2. GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens。仅选 btc-ai-live 仓库，仅添加 Actions 读写权限，设到期提醒。该权限还能操作此仓库的其他工作流，请妥善保管。
3. 在 Worker Settings → Variables and Secrets 添加 Secret，名称 GH_DISPATCH_TOKEN，值粘贴令牌。不要写进代码、日志或聊天。
4. Worker Settings → Triggers → Cron Triggers 添加 `*/5 * * * *` 并保存。若需要停用，删除触发器并撤销令牌。
5. 检查 Worker 日志是否显示 GitHub accepted dispatch，再查 GitHub Actions 的 workflow_dispatch 运行、Save Cloud State 步骤和 state.json 的 lastRunAt。连续验证至少三次。接受请求不代表执行完毕。GitHub 排队、行情中断或凭据到期都可能延迟扫描。
