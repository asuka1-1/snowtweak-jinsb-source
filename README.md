# SnowTweak 2.0.0

重新写过的主屏幕飘雪，不是之前那套诊断原型的延续。

## 在 Jinsb 里添加

```
https://raw.githubusercontent.com/asuka1-1/snowtweak-jinsb-source/main/repo.json
```

添加后刷新一次源。不要把 GitHub 的 `blob/` 网页当成源地址。

## 这一版

- 雪花从屏幕上方进入，左右轻轻摆动后从下方离开。循环接缝在屏幕外。
- 大小、快慢、相位都不一样，避免一起齐刷刷掉下来。
- 只挂在主屏幕上，并且必须画在图标和 Dock 后面。做不到这一点就不显示。
- 不拦触摸，没有钩子。
- 雪量、下落速度、透明度可以改。关掉开关会把雪去掉。

锁屏、控制中心和其他 App 不在这版里。发布时没有在真机上跑过。

`repo.json` 里的 SHA-256 是安装包文件的原始字节，不是 Git blob SHA。
