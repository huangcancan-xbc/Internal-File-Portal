# 文件全流程管控系统

> 📁 项目背景
>
> 这是我实习期间负责开发的一个企业内部文件全流程管控系统。
>
> 项目来源于公司实际业务需求，由 XX（高级工程师）负责核心需求设计与技术选型，我根据明确的功能要求、业务流程及指定技术栈独立完成系统开发与交付。由于项目研发周期紧、交付要求高，公司积极鼓励引入 AI 生产力工具提效。
>
> 因此，整个项目采用了 **"需求驱动 + Multi-Agent 协同开发 + 自动化与人工双重 Code Review"** 的开发模式。我基于 **Hermes Agent** 与 **Claude Code** 辅助完成需求拆解、任务规划、代码生成、模块开发、重构及问题排查，并结合 Agent 自动化 Code Review、功能测试以及人工业务逻辑验证，对代码质量、异常处理和边界场景进行持续优化，最终完成了一个可部署、可运行的企业内部管理系统。
>
> 该系统主要部署于公司内网，面向部分内部员工使用，重点关注文件全生命周期管理、权限控制、操作审计和安全访问等能力，非常适用于小团队、企业内网以及对数据安全、权限管理要求较高的场景（如军工、保密单位等）。
>
> 后来，一位网友给我提了个需求。他们团队只有几个人，同时做着好几个项目，有的由一个人独立完成，有的需要多人协作。他希望能按项目把策划方案、图纸、汇报 PPT 等文件集中起来，由专人审核，确认哪一份是团队定稿。每份文件都要能回溯历史版本，查到每次更新的记录。

![网友留言，团队希望按项目归集文件、指定专人审核，并保留版本和更新日志](docs/images/team-request.png)

## 📺 项目演示

[![Bilibili](https://img.shields.io/badge/Bilibili-项目演示-FE2C55?style=for-the-badge&logo=bilibili&logoColor=white)](https://www.bilibili.com/video/BV1EWTK6iEV4/)

## 内置管理员账号与密码

| 角色 | 登录账号 | 初始密码 |
| --- | --- | --- |
| 系统管理员 | `admin` | `admin` |

本机预览、Docker Compose 和手动部署首次建库时都只创建这一个账号。**首次登录后，请在「个人信息」中修改密码。** 重启或升级不会重置已修改的密码。

## 项目协作与版本管理

### 项目空间

管理员在 **用户管理** 中为团队成员创建账号。张三登录后，在 **项目空间** 新建「项目一」，邀请王五协作，指定李四审核。每张项目卡片都能看到成员、文件数和定稿进度。

![项目空间显示项目一、项目二和项目三的成员及定稿进度](docs/images/projects.jpg)

### 文件与定稿

张三上传 `方案.docx`，王五维护 `进度表.xlsx`。更新文件时，打开 **版本记录 → 上传新版本**，选择相同扩展名的文件并填写更新说明。

**最新版本**和**团队定稿**分开显示。下图中，`方案.docx` 的第三稿仍在审核，团队可以点击绿色版本号下载已通过的第一稿。

![项目一的文件列表，同时显示最新版本和团队定稿](docs/images/project-files.jpg)

### 审核与回溯

张三在第二稿上点击 **提交审核**。李四从 **待我审核** 打开方案，选择 **退回修改**，请张三补充验收日期。张三上传第三稿后再次送审。李四点击 **通过并定稿** 后，团队定稿才会更新。

| 审核第三稿 | 回看前两稿的审核意见 |
| :---: | :---: |
| ![李四可预览方案并选择通过或退回](docs/images/version-review.jpg) | ![张三提交方案后，李四留下的审核意见](docs/images/version-history.jpg) |

审核人不能是该稿的作者或送审人。待审期间不能上传或恢复版本。审核结束后，点击 **恢复此版** 可从历史版本创建新草稿，原有的修改记录和审核意见都会保留。

**我的文件** 和 **公共目录** 也支持版本记录。将文件收录到项目后，原文件和项目副本各自更新。管理员可在 **审计日志** 查询操作和拷贝明细，在 **回收站** 恢复文件及其历史版本。

## 本机预览

准备好 Python 3.12、uv 和 Node.js（建议使用 24）。在仓库根目录执行以下命令，已有 `.venv` 时跳过第一行。

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
```

构建完成后，按系统选择一条启动命令。

| 系统 | 启动命令 |
| --- | --- |
| Windows PowerShell | `.\.venv\Scripts\python.exe -B backend\preview.py` |
| Linux / macOS | `.venv/bin/python -B backend/preview.py` |

打开 `http://127.0.0.1:5180/`，使用上方的内置管理员账号登录。预览仅监听本机，SQLite 数据库和上传文件保存在 `backend/instance/preview/`。

首次启动时项目空间为空。截图中的张三、李四和示例项目仅用于展示，系统不会自动创建这些数据。

## 开发与部署

前端使用 React、Vite 和 Tailwind CSS，后端使用 Flask、SQLAlchemy 和 JWT。团队部署默认使用 MySQL。

### Docker Compose 部署

准备好 Node.js 和 Docker Compose。首次部署时，将仓库根目录的 `.env.example` 复制为 `.env`。设置 `MYSQL_ROOT_PASSWORD`，为 `SECRET_KEY` 和 `JWT_SECRET_KEY` 分别生成随机值，并将 `CORS_ORIGINS` 设为实际访问地址。

在仓库根目录先构建前端，再启动 MySQL、后端和 Nginx。

```sh
npm --prefix frontend ci
npm --prefix frontend run build
docker compose up -d --build
docker compose ps
```

服务启动后，在服务器上打开 `http://localhost/`。向团队开放前，请先登录并修改管理员初始密码。更新时请保留 `.env` 文件和 `mysql_data`、`uploads_data` 两个数据卷。

### 手动部署

创建 MySQL 数据库，配置 `DATABASE_URL` 和上述应用密钥。按本机预览的步骤安装依赖并构建前端。Linux 下在 `backend/` 目录运行 `../.venv/bin/gunicorn --bind 127.0.0.1:5000 'app:create_app()'`。将 Nginx 静态目录指向 `frontend/dist/`，把 `/api/` 请求转发到 `http://127.0.0.1:5000`。

[部署与运维](docs/deployment.md) · [接口文档](docs/api.md)
