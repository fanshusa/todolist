# 待办事项列表应用部署指南

本指南将帮助您将待办事项列表应用部署到远端服务器，同时保持数据存储在用户本地浏览器中。

## 部署方案概述

由于本应用使用 `localStorage` 存储数据，所有用户数据都保存在用户自己的浏览器中，服务器仅负责提供静态文件。这种架构使得部署非常简单，您可以选择以下任何一种方式进行部署。

## 方案一：使用 GitHub Pages 部署（推荐）

GitHub Pages 是一个免费的静态网站托管服务，非常适合部署此类应用。

### 步骤：

1. **创建 GitHub 仓库**
   - 登录您的 GitHub 账户
   - 创建一个新的仓库（可以命名为 `todo-list-app` 或其他名称）
   - 不要初始化 README 文件（我们将直接上传现有文件）

2. **上传项目文件**
   - 打开终端或命令提示符
   - 导航到项目目录：`cd /home/user/vibecoding/workspace/todo-list`
   - 初始化 Git 仓库：`git init`
   - 添加所有文件：`git add .`
   - 提交更改：`git commit -m "初始提交"`
   - 连接到 GitHub 仓库：`git remote add origin https://github.com/您的用户名/您的仓库名.git`
   - 推送到 GitHub：`git push -u origin master`

3. **启用 GitHub Pages**
   - 在 GitHub 仓库页面，点击 "Settings"（设置）选项卡
   - 向下滚动到 "GitHub Pages" 部分
   - 在 "Source"（源）下拉菜单中，选择 "master branch"（master 分支）
   - 点击 "Save"（保存）按钮
   - 几分钟后，您的应用将可以通过提供的 URL 访问

## 方案二：使用 Netlify 部署

Netlify 是另一个流行的静态网站托管服务，提供简单的拖放部署功能。

### 步骤：

1. **创建 Netlify 账户**
   - 访问 [Netlify 官网](https://www.netlify.com/) 并注册一个免费账户

2. **部署应用**
   - 登录后，点击 "New site from Git"（从 Git 新建站点）或直接拖放项目文件夹
   - 如果选择 Git 方式，连接您的 GitHub 账户并选择您的仓库
   - 配置构建设置（对于纯静态网站，通常不需要特殊配置）
   - 点击 "Deploy site"（部署站点）按钮
   - 部署完成后，您将获得一个随机生成的 URL，可以稍后自定义

## 方案三：使用自己的服务器部署

如果您拥有自己的 Web 服务器，可以按照以下步骤部署：

### 步骤：

1. **准备服务器**
   - 确保您的服务器已安装 Web 服务器软件（如 Nginx、Apache 等）
   - 确保服务器已配置好基本的 HTTP 服务

2. **上传文件**
   - 使用 FTP 客户端（如 FileZilla）或 SCP 命令将项目文件上传到服务器
   - 例如，使用 SCP 命令：
     ```bash
     scp -r /home/user/vibecoding/workspace/todo-list/* username@your-server.com:/var/www/html/todo-list/
     ```

3. **配置 Web 服务器**
   - 如果需要，配置您的 Web 服务器以提供对上传文件的访问
   - 例如，对于 Nginx，您可以创建一个简单的服务器块：
     ```nginx
     server {
         listen 80;
         server_name todo.yourdomain.com;
         root /var/www/html/todo-list;
         index index.html;
         
         location / {
             try_files $uri $uri/ =404;
         }
     }
     ```

4. **访问应用**
   - 在浏览器中输入您的服务器地址或域名，例如 `http://your-server.com/todo-list` 或 `http://todo.yourdomain.com`

## 数据存储说明

无论您选择哪种部署方案，本应用的数据存储方式保持不变：

- 所有任务数据都存储在用户浏览器的 `localStorage` 中
- 数据完全保存在用户本地，不会传输到服务器
- 不同用户之间的数据相互独立，互不干扰
- 清除浏览器缓存或使用隐私模式可能会导致数据丢失

## 自定义域名（可选）

如果您拥有自己的域名，可以将其指向您部署的应用：

1. **GitHub Pages**：在仓库设置的 GitHub Pages 部分，可以添加自定义域名
2. **Netlify**：在站点设置中，可以添加自定义域名
3. **自己的服务器**：在域名注册商的 DNS 设置中，创建 A 记录或 CNAME 记录指向您的服务器 IP 地址

## 部署后的验证

部署完成后，建议进行以下验证：

1. 在不同浏览器中访问您的应用
2. 添加一些测试任务，然后刷新页面，确认数据是否正确保存
3. 测试任务的添加、标记完成和删除功能是否正常工作

## 故障排除

如果遇到问题，请检查：

1. 文件是否正确上传到服务器
2. 服务器的文件权限是否正确设置
3. Web 服务器配置是否正确
4. 浏览器控制台是否有错误信息

如有其他问题，请参考您选择的部署平台的官方文档或寻求技术支持。