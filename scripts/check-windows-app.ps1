# Installs the given installer, starts the app and checks that its windows are really
# there: visible, responding and with a web page inside. Saves a picture of the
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
  public class Info { public IntPtr Handle; public int Left, Top; public string Title, Class; public bool Visible, Hung, Page; public int Width, Height, PageLeft, PageTop, PageWidth, PageHeight; }
  static string Name(IntPtr h) { var s = new StringBuilder(256); GetClassNameW(h, s, 256); return s.ToString(); }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  // Makes Windows work out the window's frame again, which removes a stray title bar.
  public static void CleanFrame(IntPtr h) { SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, 0x0037); }
  public static List<Info> Of(uint wanted) {
    var all = new List<Info>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != wanted) return true;
      var t = new StringBuilder(256); GetWindowTextW(h, t, 256);
      Rect r; GetWindowRect(h, out r);
      var i = new Info { Handle = h, Left = r.Left, Top = r.Top, Title = t.ToString(), Class = Name(h), Visible = IsWindowVisible(h), Hung = IsHungAppWindow(h), Width = r.Right - r.Left, Height = r.Bottom - r.Top };
      // The page itself is drawn by WebView2's own process in a window of this class.
      EnumChildWindows(h, (c, x) => { if (Name(c) == "Chrome_RenderWidgetHostHWND") { Rect q; GetWindowRect(c, out q); i.Page = true; i.PageLeft = q.Left - r.Left; i.PageTop = q.Top - r.Top; i.PageWidth = q.Right - q.Left; i.PageHeight = q.Bottom - q.Top; } return true; }, IntPtr.Zero);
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
$windows | Format-Table Title, Class, Visible, Hung, Page, Width, Height, PageLeft, PageTop, PageWidth, PageHeight -AutoSize | Out-String -Width 200 | Write-Host
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = [Drawing.Bitmap]::new($area.Width, $area.Height)
[Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
$image.Save([IO.Path]::GetFullPath($Picture, $PWD.Path))
# The widget has just taken the focus from the pet, when a title bar could be painted over
# the top of his window. If cleaning the frame changes the picture there, one was.
function Get-Corner($window) {
  $part = [Drawing.Bitmap]::new(12, 18)
  [Drawing.Graphics]::FromImage($part).CopyFromScreen($window.Left + 2, $window.Top + 2, 0, 0, $part.Size)
  (0..11 | ForEach-Object { $x = $_; 0..17 | ForEach-Object { $part.GetPixel($x, $_).Name } }) -join ""
}
$pet = $windows | Where-Object { $_.Visible -and -not $_.Title -and $_.Height -gt $_.Width } | Select-Object -First 1
$bar = $false
if ($pet) {
  $before = Get-Corner $pet
  [Win]::CleanFrame($pet.Handle)
  Start-Sleep 1
  $bar = $before -ne (Get-Corner $pet)
}
Stop-Process -Id $app.Id
if ($bar) { throw "A title bar is painted over the pet's window" }
# The widget and the pet have no title: the app blanks it with the title bar. Their page
# must cover the whole window, or a strip of the title bar shows.
$good = $windows | Where-Object { $_.Visible -and $_.Page -and -not $_.Hung }
$bare = $good | Where-Object { -not $_.Title -and $_.PageLeft -eq 0 -and $_.PageTop -eq 0 -and $_.PageWidth -eq $_.Width -and $_.PageHeight -eq $_.Height }
if (-not ($good | Where-Object { $_.Title -eq "Commit Warrior" -and $_.Width -gt 300 })) { throw "The main window is not on screen with a page in it" }
if (-not ($bare | Where-Object { $_.Width -ge 380 -and $_.Width -eq $_.Height })) { throw "The widget is not on screen with a page that fills it" }
if (-not ($bare | Where-Object { $_.Width -ge 160 -and $_.Height -gt $_.Width })) { throw "The pet is not on screen with a page that fills it" }
