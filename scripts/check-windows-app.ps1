# Installs the given installer, starts the app and checks that its windows are really
# there: visible, titled, responding and with a web page inside. Saves a picture of the
# screen next to the installer. Used by the release workflow.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Picture)
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  delegate bool Each(IntPtr h, IntPtr l);
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Each f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  public class Info { public string Title, Class; public bool Visible, Hung, Page; public int Width, Height; }
  static string Name(IntPtr h) { var s = new StringBuilder(256); GetClassNameW(h, s, 256); return s.ToString(); }
  public static List<Info> Of(uint wanted) {
    var all = new List<Info>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != wanted) return true;
      var t = new StringBuilder(256); GetWindowTextW(h, t, 256);
      Rect r; GetWindowRect(h, out r);
      var i = new Info { Title = t.ToString(), Class = Name(h), Visible = IsWindowVisible(h), Hung = IsHungAppWindow(h), Width = r.Right - r.Left, Height = r.Bottom - r.Top };
      // The page itself is drawn by WebView2's own process in a window of this class.
      EnumChildWindows(h, (c, x) => { if (Name(c) == "Chrome_RenderWidgetHostHWND") i.Page = true; return true; }, IntPtr.Zero);
      all.Add(i); return true;
    }, IntPtr.Zero);
    return all;
  }
}
"@
$setup = Start-Process $Installer -ArgumentList "/S" -PassThru -Wait
if ($setup.ExitCode -ne 0) { throw "The installer ended with $($setup.ExitCode)" }
$env:CW_WIDGET_OPEN = "3000"
$app = Start-Process "$env:LOCALAPPDATA/Commit Warrior/commit-warrior.exe" -PassThru
Start-Sleep 25
$app.Refresh()
if ($app.HasExited) { throw "The app stopped by itself with $($app.ExitCode)" }
$windows = [Win]::Of($app.Id)
$windows | Format-Table Title, Class, Visible, Hung, Page, Width, Height -AutoSize | Out-String -Width 200 | Write-Host
Write-Host "PowerShell's main window: '$($app.MainWindowTitle)'"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = [Drawing.Bitmap]::new($area.Width, $area.Height)
[Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
$image.Save([IO.Path]::GetFullPath($Picture, $PWD.Path))
Stop-Process -Id $app.Id
foreach ($title in "Commit Warrior", "Commit Warrior Widget") {
  $found = $windows | Where-Object { $_.Title -eq $title -and $_.Visible -and $_.Page -and -not $_.Hung -and $_.Width -gt 100 -and $_.Height -gt 100 }
  if (-not $found) { throw "'$title' is not on screen with a page in it" }
}
