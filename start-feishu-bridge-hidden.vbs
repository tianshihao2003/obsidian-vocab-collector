' 后台启动飞书生词本收词桥，日志写到 feishu-bridge\bridge.log
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = base & "\feishu-bridge"
shell.Run "cmd /c node bridge.mjs >> bridge.log 2>&1", 0, False
