# zashboard-writer

面板的写能力后端。mihomo 的 RESTful API 只能读不能写——改策略组、加规则、
绑定设备都得落回 `config.yaml` 再热重载，这个服务就是干这件事的。

只在局域网跑，不要暴露到公网。

## 它做什么

| 接口 | 说明 |
| --- | --- |
| `GET /api/health` | 探活，返回模板与运行态文件是否存在 |
| `GET/POST/PATCH/DELETE /api/groups[...]` | 策略组增删改查（只动 `proxy-groups`） |
| `GET/POST/DELETE /api/device-modes` | 设备模式：`direct` / `rules` / `global`，写进 `# BEGIN/END DEVICE-ROUTES` |
| `GET/POST/DELETE /api/bindings` | 旧绑定接口，兼容用；新逻辑同 `/api/device-modes` |
| `GET/POST/DELETE /api/domains` | 域名规则，只有 `target: direct\|proxy`；proxy 走 `GLOBAL_GROUP`，写进 `# BEGIN/END PROXY-DOMAINS` |
| `GET/POST/PATCH/DELETE /api/nodes` | 单节点增删改（转调 sub-store 的订阅接口） |

## 安全设计

- 每次写入前把模板和运行态两份配置备份到 `BACKUP_DIR`，保留最近 20 组
- 写完后立刻 `PUT /configs?force=true` 热重载，并校验结果（组/规则是否真的出现）
- 校验失败自动回滚到备份并再次重载
- CORS 只放行 `ALLOWED_ORIGINS` 里的来源
- 设备规则放在私网直连之后、代理域名规则之前；`rules` 模式不写规则，沿用全局规则

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8099` | 监听端口（注意避开路由器自带的 8099） |
| `TEMPLATE` | `/data/ShellCrash/yamls/config.yaml` | ShellCrash 的配置模板 |
| `LIVE` | `/tmp/ShellCrash/config.yaml` | 内核实际加载的配置 |
| `BACKUP_DIR` | 同目录 `backups` | 备份目录 |
| `CORE` | `http://127.0.0.1:9999` | mihomo 控制接口 |
| `SUBSTORE_URL` | 空 | sub-store 基址，含后端路径，用于节点接口 |
| `NODES_SUB` | `my-nodes` | 节点清单落点（sub-store 里的本地订阅名） |
| `ROUTING_FILE` | `/app/routing.json` | 设备模式持久化文件（部署时 `/app` 挂在 U 盘上） |
| `GLOBAL_GROUP` | `🔒 固定` | 全局代理使用的策略组 |
| `ALLOWED_ORIGINS` | 空（全放行） | 逗号分隔的面板来源 |

## 部署

```bash
docker run -d --name zashboard-writer --restart unless-stopped \
  --network host \
  -v /mnt/usb-xxxx/zashboard-writer:/app \
  -v /mnt/usb-xxxx/shellcrash:/shellcrash \
  -v /mnt/usb-xxxx/live-cfg:/live \
  -e PORT=18099 \
  -e TEMPLATE=/shellcrash/yamls/config.yaml \
  -e LIVE=/live/config.yaml \
  -e BACKUP_DIR=/app/backups \
  -e CORE=http://127.0.0.1:9999 \
  -e SUBSTORE_URL=http://<nas>:3001/<backend-path> \
  -e ALLOWED_ORIGINS=http://<router>:9999 \
  node:22-alpine node /app/writer.js
```

## 两个部署坑

**1. 小米路由器的 OPA 策略只允许挂载 `/mnt/usb-*`**

`/data/ShellCrash` 是 U 盘上的符号链接，可以直接挂；但运行态配置在 `/tmp`
（tmpfs），容器挂不进去。需要先在宿主机做个 bind mount：

```bash
mount --bind /tmp/ShellCrash /mnt/usb-xxxx/live-cfg
```

这条要在重启后重新执行，可以写进开机脚本。

**2. 8099 被路由器自带的 nginx 占用**

换端口，且要在 `ALLOWED_ORIGINS` 里填面板的真实地址。
