# 接口文档

[返回首页](../README.md) · [开发与部署](deployment.md)

登录成功后，将 `data.access_token` 放入请求头 `Authorization: Bearer <token>`。查询通常返回 `{ data: ... }`，操作结果使用 `message`，失败使用 `error`。下载和预览接口直接返回文件或转换后的内容。

## 认证模块 `/api/auth`

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 提交 `account`、`password` 和可选的 `remember`，默认只签发访问令牌 |
| POST | `/api/auth/logout` | 退出登录 |
| GET | `/api/auth/me` | 获取当前用户信息及权限 |
| PUT | `/api/auth/profile` | 更新个人资料 |
| POST | `/api/auth/refresh` | 使用刷新令牌获取新的访问令牌，返回顶层字段 `access_token` |
| POST | `/api/auth/change-password` | 修改密码 |

## 管理模块 `/api/admin`（需管理员权限）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/stats` | 系统概览，含项目总数 `projects` 和未删除文件的待审核数 `pending_reviews` |
| GET | `/api/admin/users` | 用户列表（分页+搜索） |
| POST | `/api/admin/users` | 创建用户 |
| GET | `/api/admin/users/<id>` | 获取用户详情 |
| PUT | `/api/admin/users/<id>` | 更新用户信息 |
| DELETE | `/api/admin/users/<id>` | 禁用账号，保留文件。管理页的「永久删除」通过 PUT 将状态改为 `deleted` |
| POST | `/api/admin/users/<id>/reset-password` | 重置密码，未提供 `new_password` 时由系统生成，结果在 `data.new_password` |
| GET | `/api/admin/users/<id>/permissions` | 获取用户权限 |
| POST | `/api/admin/users/<id>/permissions` | 设置用户权限 |
| GET | `/api/admin/config` | 获取系统配置 |
| PUT | `/api/admin/config` | 用 `values` 对象批量提交配置，兼容单项 `key` 和 `value` |

## 文件模块 `/api/files`（需登录）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/files/upload` | 上传文件（支持批量） |
| GET | `/api/files/` | 按 `scope` 查询。`directory_id=root` 只查根目录，传目录 ID 只查该层，省略时包含所有子目录 |
| GET | `/api/files/filter-options` | 获取筛选下拉选项 |
| GET | `/api/files/<id>/download` | 下载文件 |
| GET | `/api/files/<id>/preview` | 预览文件 |
| DELETE | `/api/files/<id>` | 管理员将文件及全部版本移入回收站 |
| POST | `/api/files/batch/delete` | 批量删除 |
| POST | `/api/files/batch/move` | 批量移动 |
| POST | `/api/files/batch/copy` | 批量拷贝 |
| GET | `/api/files/recycle-bin` | 回收站列表 |
| POST | `/api/files/<id>/restore` | 从回收站恢复文件，待审版本没有合适的审核人时返回 HTTP 409 |
| DELETE | `/api/files/<id>/permanent` | 永久删除 |
| DELETE | `/api/files/recycle-bin/empty` | 清空回收站 |
| PUT | `/api/files/<id>/rename` | 重命名文件 |
| PUT | `/api/files/<id>/move` | 移动文件 |
| POST | `/api/files/<id>/copy` | 拷贝文件 |
| GET | `/api/files/directories` | 目录列表 |
| POST | `/api/files/directories` | 创建目录 |
| DELETE | `/api/files/directories/<id>` | 删除空目录，回收站中仍关联该目录的文件也计入检查 |
| PUT | `/api/files/directories/<id>/rename` | 重命名目录 |

移动和拷贝支持 `target_directory_id`，传 `null` 表示根目录。批量操作按文件返回结果。拷贝提交失败时，系统会回滚记录并清理本次创建的副本。

公共目录默认显示当前层的文件，在根目录按文件名搜索时也会查找子目录。文件名、账号和姓名搜索中的 `%` 和 `_` 按普通字符匹配。

## 审计模块 `/api/audit`（需管理员权限）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/audit/logs` | 审计日志查询（筛选+分页） |
| GET | `/api/audit/log-options` | 获取日志筛选下拉选项。传 `module=copy` 获取拷贝记录的选项 |
| GET | `/api/audit/copy` | 文件拷贝及项目收录明细，含源文件名、来源路径和目标路径 |

**审计日志 → 文件操作** 中的批量拷贝按次汇总。**文件拷贝** 使用 `/api/audit/copy` 逐份列出来源和去向，导出沿用当前筛选条件。`hide_deleted=1` 按用户 ID 排除已删除账号，保留改名、停用和锁定账号的历史记录。

文件列表与两类审计记录共用 `start_date` 和 `end_date`。页面按本地时间选择，转换为 UTC 后提交。接口接受日期或 ISO 时间，未指定时区时按 UTC 处理。结束值精确到日期时包含整天，精确到分钟时包含整分钟。

## 公告模块 `/api/announcements`

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/announcements/` | 公告列表 |
| POST | `/api/announcements/` | 创建公告（管理员） |
| DELETE | `/api/announcements/<id>` | 删除公告（管理员） |

## 项目与版本（需登录）

| 方法 | 路径 | 参数与用途 |
|---|---|---|
| GET | `/api/projects` | 可访问的项目、成员和文件统计 |
| GET | `/api/projects/people` | 可选协作人员 |
| POST | `/api/projects` | 创建项目，提交 `name`、`description`、`member_ids`、`reviewer_id` |
| PUT | `/api/projects/<id>` | 完整更新项目，字段与创建时相同 |
| GET | `/api/projects/<id>/files` | `keyword`、`page`、`per_page` 和 `status`，支持 draft、pending、rejected、approved、final（已有定稿） |
| POST | `/api/projects/<id>/files` | multipart，`files` 多文件与可选 `change_note`，逐项返回上传结果 |
| POST | `/api/projects/<id>/import` | `file_id`、`base_version`，复制文件库当前内容 |
| GET | `/api/projects/reviews` | 当前审核人的跨项目待审队列 |
| GET | `/api/files/<id>/versions` | 版本、审核时间线及当前账号可用操作 |
| POST | `/api/files/<id>/versions` | multipart，`file`、`base_version`、`change_note` |
| GET | `/api/files/<id>/versions/<n>/download` | 下载指定版本 |
| GET | `/api/files/<id>/versions/<n>/preview` | 预览指定版本 |
| POST | `/api/files/<id>/versions/<n>/restore` | `base_version` 与可选 `change_note`，从指定历史版本创建新版本 |
| POST | `/api/files/<id>/versions/<n>/submit` | 送审最新草稿 |
| POST | `/api/files/<id>/versions/<n>/review` | `decision` 为 approve 或 reject，退回时必须填写 `review_note` |

## 权限与数据边界

| 角色或场景 | 操作范围 |
|---|---|
| 启用的账号 | 可建项目，选人时可查看启用账号的姓名和账号 |
| 项目负责人、管理员 | 可修改项目说明、成员、审核人。管理员可访问全部项目和管理回收站 |
| 项目成员 | 可查看、下载、更新、恢复和送审项目文件。项目与公开、私有文件区相互独立 |
| 指定审核人 | 自动加入项目。仅此人能作出审核决定，且不能是该版本作者或送审人，管理员也不能越过此规则 |
| 公共目录 | 版本记录沿用下载权限。管理员或具有上传、下载权限的原文件所有者可更新。收录需要下载和拷贝权限，普通账号默认没有拷贝权限 |
| 我的文件 | 普通用户管理自己的私有文件。管理员可通过接口管理私有文件的版本，只有文件所有者可将其收录到项目 |
| 回收站 | 移入回收站时保留版本和定稿，恢复后继续使用。永久删除和清空会移除相应文件的全部版本，系统审计日志保留 |

- 每次上传保留一份独立内容，恢复仅引用同一文件的历史内容。版本号按文件递增。基准版本过期时返回 HTTP 409，请刷新记录并核对同事的修改后重试。
- 待审版本锁定，审核结束前不能上传或恢复。审核人停用时由项目负责人或管理员重新指定。文件更新日志记录版本作者、时间、说明、恢复来源、送审人、审核人及审核意见。
- DWG、DXF、PPT、PPTX 支持存储、版本管理和审核，核对内容时请下载到本地软件。PDF、图片、文本、Markdown、DOCX 和 XLSX 可在浏览器中预览。预览窗口支持切换主题和全屏阅读，文字及表格可调节字号。DOCX 展示标题、段落和表格，XLSX 展示活动工作表的单元格值，完整排版与图片请下载原件核对。
- 公开和私有文件区也提供版本记录。独立上传的同名文件不会自动合并，追加版本请点文件旁的版本号。同一项目中并发上传同名文件时，只创建一份版本记录。移入回收站的项目文件仍保留原名。
- 从回收站恢复待审文件时，系统会核对当前审核人。若审核人未指定、已停用或是该版作者或送审人，文件会留在回收站。请负责人或管理员先在 **项目设置** 中重新指定审核人，再恢复文件。
