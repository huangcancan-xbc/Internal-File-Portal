# 开发、部署与运维

[返回首页](../README.md) · [Docker Compose](#docker-compose-部署) · [手动部署](#手动部署) · [配置说明](#配置说明) · [备份与升级](#备份与升级) · [常见问题](#常见问题)

## 本地开发

单机试用可直接按[本机预览](../README.md#本机预览)启动。需要热更新时，先按该节安装依赖，再从仓库根目录打开两个终端，分别运行 Flask 和 Vite。开发环境与本机预览各自保存数据。

后端默认连接 MySQL。以下示例使用 SQLite，数据库保存在 `backend/instance/portal.db`，上传文件保存在 `backend/uploads/`。

```powershell
# Windows PowerShell
$env:DATABASE_URL = "sqlite:///portal.db"
.\.venv\Scripts\python.exe -B backend\app.py
```

```bash
# Linux / macOS
DATABASE_URL=sqlite:///portal.db .venv/bin/python -B backend/app.py
```

在另一个终端运行 `npm --prefix frontend run dev`，访问 [Vite 开发页](http://localhost:5173/)。前端将 `/api` 代理到本机 5000 端口。开发服务器只用于本地调试。

### 运行测试

后端测试使用 `.codex-tmp/` 内的临时数据库和文件目录。以下命令均在仓库根目录运行。

```powershell
$env:PYTHONPATH = (Resolve-Path backend).Path
.\.venv\Scripts\python.exe -B -m unittest discover -s backend/tests -v
```

```bash
PYTHONPATH=backend .venv/bin/python -B -m unittest discover -s backend/tests -v
```

```bash
node --test frontend/tests/dateRange.test.js
npm --prefix frontend run lint
npm --prefix frontend run build
```

## Docker Compose 部署

[Compose 配置](../docker-compose.yml)会构建后端镜像，并把 `frontend/dist/` 挂载到 Nginx。部署前先构建前端。服务器没有 Node.js 时，在开发机上构建后将 `frontend/dist/`、`backend/`、`docker-compose.yml`、`nginx.conf` 和 `.env.example` 一起部署，排除本机的虚拟环境、缓存、`instance/` 和 `uploads/`。

```bash
npm --prefix frontend ci
npm --prefix frontend run build
```

首次部署时把 [.env.example](../.env.example) 复制为 `.env`。已部署的环境沿用原有配置。设置 `MYSQL_ROOT_PASSWORD`，为 `SECRET_KEY` 和 `JWT_SECRET_KEY` 分别生成独立的随机值，并将 `CORS_ORIGINS` 设为实际访问源。Linux 或 macOS 可运行 `openssl rand -hex 32` 生成一个随机值。

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

数据库健康检查通过后，后端会自动初始化表。用 `curl -I http://localhost/` 检查前端，应返回 200。未登录时访问 `http://localhost:5000/api/auth/me` 应返回 401。

新库的默认管理员账号和密码均为 `admin`。请在向团队开放服务前登录工作台并在 **个人信息** 中修改密码。Compose 默认映射 80、5000 和 3306 端口，请按实际访问范围调整映射。

## 手动部署

| 软件 | 最低版本 | 说明 |
|---|---|---|
| Python | 3.12 | 与后端 Docker 镜像一致 |
| MySQL | 8.0+ | 或 MariaDB 10.5+。开发环境可用 SQLite |
| Node.js | 20.19 | 前端开发、构建及检查。使用 Node.js 22 时需 22.13 或以上，也可使用 24 |
| Nginx | 1.20+ | 生产环境反向代理（可选） |

### 数据库和后端

创建数据库，向应用账号授予该库所需的建表和读写权限。

```sql
CREATE DATABASE file_control
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

按照[本机预览](../README.md#本机预览)准备项目内的 `.venv` 和依赖。在服务环境中设置 `DATABASE_URL`、`SECRET_KEY`、`JWT_SECRET_KEY` 和 `CORS_ORIGINS`。将下面的 MySQL 连接示例替换为实际的用户名、密码和主机。

```ini
DATABASE_URL=mysql+pymysql://user:password@localhost:3306/file_control?charset=utf8mb4
```

从仓库根目录运行与系统对应的命令。

```bash
# Linux
cd backend
../.venv/bin/gunicorn --bind 127.0.0.1:5000 --workers 4 --timeout 120 'app:create_app()'
```

```powershell
# Windows PowerShell
uv pip install --python .venv\Scripts\python.exe waitress
Set-Location backend
..\.venv\Scripts\waitress-serve.exe --host=127.0.0.1 --port=5000 --threads=4 --call app:create_app
```

### 前端和 Nginx

按 [Docker Compose 部署](#docker-compose-部署)中的构建命令生成 `frontend/dist/`。将 [nginx.conf](../nginx.conf) 中的 `root` 换为该目录的绝对路径，`proxy_pass` 换为 `http://127.0.0.1:5000`。保留 `try_files $uri $uri/ /index.html`，以便直接打开项目详情等前端路由。

### Linux 系统服务

使用 systemd 时，可将以下内容保存为 `/etc/systemd/system/file-control.service`。请按安装位置调整路径，并在 `/etc/file-control.env` 中配置上述环境变量。服务账号需能写入上传目录。

```ini
[Unit]
Description=File Control Backend
After=network.target mysql.service

[Service]
Type=notify
User=www-data
Group=www-data
WorkingDirectory=/opt/file-control/backend
EnvironmentFile=/etc/file-control.env
ExecStart=/opt/file-control/.venv/bin/gunicorn \
    --bind 127.0.0.1:5000 \
    --workers 4 \
    --timeout 120 \
    app:create_app()
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo mkdir -p /opt/file-control/backend/uploads
sudo chown -R www-data:www-data /opt/file-control/backend/uploads
sudo systemctl daemon-reload
sudo systemctl enable --now file-control
journalctl -u file-control -f
```

## 配置说明

### 环境变量

以下为[后端配置](../backend/config.py)的开发默认值。Docker Compose 使用仓库根目录的 `.env`，手动部署时由服务进程的环境提供。

| 变量名 | 说明 | 默认值 |
|---|---|---|
| `DATABASE_URL` | 数据库连接字符串 | `mysql+pymysql://root:123456@localhost:3306/file_control?charset=utf8mb4` |
| `SECRET_KEY` | Flask 应用密钥 | `dev-secret-key-...` |
| `JWT_SECRET_KEY` | JWT 签名密钥 | `jwt-dev-secret-key-...` |
| `CORS_ORIGINS` | 允许的跨域来源（逗号分隔） | `http://localhost:5173,http://localhost:3000` |

### 应用配置

`backend/config.py` 提供默认值。管理员可在 **系统配置** 中调整单文件大小、批量总大小、密码错误上限和锁定时长。页面将六项设置一次提交，校验或写入失败时保留原有配置。上述四项保存后生效，文件大小在页面按 MB 输入，接口按字节保存。

| 配置项 | 说明 | 默认值 |
|---|---|---|
| `MAX_CONTENT_LENGTH` | 单次请求最大体积 | 100 MB |
| `SINGLE_FILE_MAX_SIZE` | 单文件上限，上传新版本时同样适用 | 50 MB |
| `BATCH_MAX_SIZE` | 一批文件的总大小，同时受单次请求上限约束 | 200 MB |
| `ALLOWED_EXTENSIONS` | 允许上传的文件扩展名 | doc, docx, xls, xlsx, pdf, pptx, dwg, dxf, txt, jpg, png 等 |
| `BLOCKED_EXTENSIONS` | 禁止上传的文件扩展名 | exe, bat, cmd, sh, ps1, vbs, js, msi, dll, scr |
| `PASSWORD_EXPIRE_DAYS` | 密码过期天数（预留） | 90 |
| `LOGIN_MAX_ATTEMPTS` | 登录失败锁定次数 | 5 |
| `LOGIN_LOCKOUT_MINUTES` | 锁定时长（分钟） | 30 |
| `JWT_ACCESS_TOKEN_EXPIRES` | 普通登录或刷新后取得的访问令牌有效期 | 2 小时 |
| `JWT_REFRESH_TOKEN_EXPIRES` | 登录接口启用 `remember` 时签发的刷新令牌有效期 | 30 天 |

**上传限制** 同时受 Flask 和 Nginx 约束。两者默认都限制每次请求为 100 MB，表单开销也计入其中。批量上传 200 MB 文件时，请分批提交，或同步调大 `MAX_CONTENT_LENGTH` 和 Nginx 的 `client_max_body_size`。

**会话超时** 和 **日志留存天数** 目前仅保存设置。系统按令牌有效期处理登录状态，审计日志不会按天数自动清理。

### 数据表

首次启动会创建表、默认管理员及其权限、`/public` 和 `/private` 根目录。再次启动时只补齐缺失的初始化数据，保留已有管理员密码。MySQL 使用数据库命名锁，SQLite 使用写事务。`create_all()` 不会修改已有表的字段。

| 表名 | 说明 |
|---|---|
| `users` | 用户账号信息 |
| `user_permissions` | 用户权限（位掩码） |
| `directories` | 目录/文件夹 |
| `file_records` | 逻辑文件与最新内容的元数据 |
| `projects` | 项目、负责人、审核人 |
| `project_members` | 项目成员关系 |
| `file_histories` | 文件所属项目、最新版本号、定稿版本号与并发控制 |
| `file_versions` | 历史内容路径、更新说明、审核记录 |
| `audit_logs` | 操作审计日志 |
| `copy_audits` | 文件拷贝专项审计 |
| `system_configs` | 系统配置键值对 |
| `announcements` | 系统公告 |

## 备份与升级

1. 暂停写入，同时备份数据库和完整的 `backend/uploads/`。Docker 部署需备份 `mysql_data` 和 `uploads_data` 两个卷。保留原来的密钥及环境配置。
2. 更新前后端代码，在仓库根目录运行 `npm --prefix frontend ci` 和 `npm --prefix frontend run build`。Compose 部署执行 `docker compose up -d --build`。手动部署则更新虚拟环境内的依赖、替换静态文件并重启后端服务。
3. 应用启动时自动创建缺失的项目和版本表，原文件路径不变。验证旧文件下载和项目送审后再恢复写入。
4. 如需回退，请先保全备份之后的变更，再同时恢复同一时间点的数据库、上传目录和应用代码。

旧文件默认显示为首版，首次追加版本或重命名时才保存原始快照，已被覆盖的旧内容无法补回。估算磁盘容量时需计入历史版本，概览页仅统计活动文件的最新版本。

手动部署可在暂停写入后运行以下备份命令，恢复时将对应的 SQL 文件导入数据库，并还原同一批上传文件。

```bash
mysqldump -u root -p file_control > backup.sql
tar czf uploads_backup.tar.gz backend/uploads/
```

## 常见问题

| 现象 | 检查项 |
|---|---|
| 找不到 Flask | 确认使用项目的 `.venv`，且已安装 `backend/requirements.txt` 中的依赖 |
| 数据库连接失败 | 检查 MySQL 服务与 `DATABASE_URL`。Compose 内的数据库主机为 `db` |
| 前端空白或刷新报 404 | 检查 `frontend/dist/`、Nginx 静态目录和 `try_files` 设置 |
| 上传失败或返回 413 | 检查写入权限、扩展名以及[文件和请求大小限制](#应用配置) |
| 重启预览后需要重新登录 | 预览服务每次启动会生成新的签名密钥，已保存的数据不受影响 |
| 中文文件名乱码 | 检查数据库及连接字符串中的 `utf8mb4` 设置 |

网页登录的访问令牌默认有效 2 小时。调用[登录接口](api.md)时显式传入 `remember: true`，才会签发 7 天有效的访问令牌和默认 30 天有效的刷新令牌。刷新后取得的访问令牌默认有效 2 小时。
