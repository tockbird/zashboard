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
| `POST /api/domains/import` | 批量导入域名规则：`{items:[{type,domain,target}]}`，一次写入 + 一次热重载（几百条秒级完成） |
| `GET/POST/DELETE /api/domains` | 域名规则，只有 `target: direct\|proxy`；proxy 走 `GLOBAL_GROUP`，写进 `# BEGIN/END PROXY-DOMAINS` |
| `GET/POST/PATCH/DELETE /api/nodes` | 单节点增删改（转调 sub-store 的订阅接口） |
| `GET/PUT/DELETE /api/storage` | 面板配置存储：字符串键值对，落在同目录 `panel-storage.json` |
| `GET/PATCH /api/providers` | 订阅列表：解析 `proxy-providers` 段，给出名字、类型、地址 |
| `PATCH /api/providers/{name}` | 改订阅地址：备份 → 改模板与运行态 → 热重载 → 校验，失败回滚 |
| `GET/POST/DELETE /api/hosts` | 本地域名映射（`host` + `ips`），落 `HOSTS_LIST`、同步写 `/etc/hosts` 的 `# BEGIN/END LAN-HOSTS` 块，并更新 runtime config 的 `hosts:` 段后热重载 |
| `GET /api/hosts/resolve?host=` | 查单个域名当前解析到哪些 IP |

## hosts 生效链路（踩过坑）

改本地域名解析，写入只到 `/etc/hosts` 是不够的。内核用的是
`/tmp/ShellCrash/config.yaml` 里 `hosts:` 段，而这段是 ShellCrash 启动时从
`/etc/hosts` **烤出来的静态快照**。运行中改 `/etc/hosts`，快照不会变，
`PUT /configs?force=true` 重读的还是旧文件。

所以保存流程要三步：写 `hosts.list` → 同步 `/etc/hosts` → **改写 runtime
config 的 `hosts:` 段**，最后才热重载。启动时也补一次（`/tmp` 是 tmpfs，
重启即失）。

**不要把 hosts 段写进模板 `yamls/config.yaml`** —— 那个文件由 `clash_modify.sh`
加工，hosts 段是它现场生成的，写进去会被覆盖。

三处一致才算生效：

```bash
nslookup <域名>                           # 客户端视角，最终判据
grep <域名> /etc/hosts                    # 系统层
grep <域名> /tmp/ShellCrash/config.yaml   # 内核层
```

## 安全设计

- 每次写入前把模板和运行态两份配置备份到 `BACKUP_DIR`，保留最近 20 组
- 写完后立刻 `PUT /configs?force=true` 热重载，并校验结果（组/规则是否真的出现）
- 校验失败自动回滚到备份并再次重载
- CORS 放行 `ALLOWED_ORIGINS` 里的来源；精确匹配不中时按主机名兜底匹配（见「三个部署坑」第 3 条）
- 设备规则放在私网直连之后、代理域名规则之前；`rules` 模式不写规则，沿用全局规则

## 面板配置存储

面板的所有设置（主题、节点自动切换参数、设备标签、收起状态……）不再放浏览器
localStorage，改为落在这个服务上的 `panel-storage.json`：

- `GET /api/storage` → 返回整份 `{ key: value }`
- `PUT /api/storage` → body `{"values": {"k": "v"}}` 合并写入；值为 `null` 表示删除该键
- `DELETE /api/storage?key=xxx` → 删单个键

写文件用「临时文件 + rename」，避免写到一半被读到；单文件上限 1MB。
路径由 `STORAGE_FILE` 决定，默认是 writer.js 同目录。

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
docker run -d --name zashboard-writer --restart always \
  --network host \
  -v /mnt/usb-xxxx/zashboard-writer:/app \
  -v /mnt/usb-xxxx/shellcrash:/shellcrash \
  -v /mnt/usb-xxxx/live-cfg:/live \
  -v /mnt/usb-xxxx/tools:/hosts \
  -v /etc/hosts:/etc/hosts \
  -e PORT=18099 \
  -e TEMPLATE=/shellcrash/yamls/config.yaml \
  -e LIVE=/live/config.yaml \
  -e BACKUP_DIR=/app/backups \
  -e STORAGE_FILE=/app/panel-storage.json \
  -e ROUTING_FILE=/app/routing.json \
  -e CORE=http://127.0.0.1:9999 \
  -e SUBSTORE_URL=http://<substore-host>:<port>/<backend-path> \
  -e HOSTS_LIST=/hosts/hosts.list \
  -e ETC_HOSTS=/etc/hosts \
  -e ALLOWED_ORIGINS="http://<router>:9999,http://<router>,<router-domain>" \
  node:22-alpine node /app/writer.js
```

> 环境变量漏配不会报错，只会静默走默认值指向不存在的路径——表现为该接口返回
> `{"error":"not found"}` 或 `{"error":"SUBSTORE_URL 未配置"}`。重建容器时逐项核对。

## 三个部署坑

**1. 小米路由器的 OPA 策略只允许挂载 `/mnt/usb-*`**

`/data/ShellCrash` 是 U 盘上的符号链接，可以直接挂；但运行态配置在 `/tmp`
（tmpfs），容器挂不进去。需要先在宿主机做个 bind mount：

```bash
mount --bind /tmp/ShellCrash /mnt/usb-xxxx/live-cfg
```

这条要在重启后重新执行，可以写进开机脚本。

**2. 8099 被路由器自带的 nginx 占用**

换端口，且要在 `ALLOWED_ORIGINS` 里填面板的真实地址。

**3. CORS 按主机名匹配，不要只写死一种访问方式**

面板可能用 IP、域名、`localhost` 访问，浏览器发出的 `Origin` 头**含端口**。
纯字符串相等判断会漏掉，于是前端报 `Failed to fetch`——请求其实发出去了，
只是浏览器因缺少 `access-control-allow-origin` 头把它拦掉。

现在的判定顺序：

1. `ALLOWED_ORIGINS` 为空 → 全放行
2. `Origin` 与 allowlist 条目完全相等 → 放行
3. allowlist 条目里的**主机名**与 `Origin` 的主机名相同 → 放行（端口、协议不限）

所以 `ALLOWED_ORIGINS` 里写 `192.168.50.1`，`http://192.168.50.1:9999` 和
`http://192.168.50.1` 都能通过；换域名访问则要把域名也加进 allowlist。

**排查 CORS 的快速手法**（不用开浏览器控制台）：

```bash
curl -s -D - -o /dev/null -H "Origin: http://<你实际访问的地址>" \
  http://<router>:18099/api/hosts | grep -i access-control-allow-origin
# 没有输出 = 会被浏览器拦截
```


## 重启后如何自恢复

| 组件 | 恢复方式 |
|---|---|
| mihomo 内核 + ShellCrash | procd 服务，开机自启 |
| 自定义规则（设备路由 / 📌 组 / 域名代理表） | 开机时 ShellCrash 用 `/data/ShellCrash/yamls/config.yaml`（本服务维护的模板）重新拼装运行配置 |
| 本 writer 容器 | `--restart=unless-stopped`，dockerd 由 `/etc/init.d/mi_docker` 开机拉起 |
| 面板定制版 UI | 落在 `/data/ShellCrash/ui`，ShellCrash 开机只会在 index.html 缺失时写占位页 |
| 面板服务端存储 / 设备路由 | 落在 USB（`panel-storage.json`、`routing.json`），重启不丢 |

**运行态配置挂载**：容器把 `/live` 挂到宿主机 `/mnt/usb-b02d2ff0/live-cfg`，
该路径是**指向 `/tmp/ShellCrash` 的符号链接**——docker 每次启动容器都会重新解析它，
所以路由器重启后运行态目录（tmpfs）重建了也能自动接上，不需要额外的开机脚本。

## 新设备默认直连

writer 每 15 秒看一次内核的连接表，凡是**路由表里没有记录**的来源 IP，自动补一条 `direct`：

```
- SRC-IP-CIDR,<新设备>/32,DIRECT,no-resolve
```

- 路由器自己的地址会跳过（本机地址取自 `os.networkInterfaces()`）。
- 已经有记录的设备不动，用户设成「按规则代理 / 全局代理 / 固定节点」都不受影响。
- 因此面板里点「按规则代理」时必须**保留记录**（`setDeviceMode('rules')`），不能删记录，
  否则下一轮轮询会把它当成新设备又改成直连。
