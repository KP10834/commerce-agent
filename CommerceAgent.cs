using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

class CommerceAgent {
    const string Url = "http://127.0.0.1:3030/";
    static bool Ready() {
        var req = (HttpWebRequest)WebRequest.Create(Url);
        req.Proxy = null;
        req.Timeout = 750;
        try {
            using (var res = req.GetResponse())
            using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                return reader.ReadToEnd().Contains("<title>KCP · 커머스 에이전트</title>");
        } catch (WebException) { return false; }
    }
    [STAThread]
    static void Main() {
        try {
            var root = AppDomain.CurrentDomain.BaseDirectory;
            if (!Ready()) {
                var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"), "--experimental-strip-types --env-file-if-exists=.env --env-file-if-exists=.env.local src/app.ts");
                info.WorkingDirectory = root;
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.EnvironmentVariables["PORT"] = "3030";

                using (var server = Process.Start(info)) {
                    for (int i = 0; i < 50 && !server.HasExited && !Ready(); i++) Thread.Sleep(200);
                    if (!Ready()) throw new Exception("앱 서버를 시작할 수 없습니다. 3030 포트와 프로젝트의 Node.js 설치를 확인하세요.");
                }
            }
            var electron = Path.Combine(root, @"node_modules\electron\dist\electron.exe");
            var launch = new ProcessStartInfo(electron, "\"" + Path.Combine(root, "desktop.cjs") + "\"");
            launch.WorkingDirectory = root;
            launch.UseShellExecute = false;
            launch.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            Process.Start(launch);
        } catch (Exception e) { MessageBox.Show(e.Message, "Commerce Agent"); }
    }
}