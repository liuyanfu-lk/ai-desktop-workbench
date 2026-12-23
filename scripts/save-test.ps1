param([int]$appId,[string]$target)
$ErrorActionPreference="Stop"
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TraceSave {
 public delegate bool EnumFn(IntPtr h,IntPtr arg);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumFn fn, IntPtr arg);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h,EnumFn fn,IntPtr arg);
 [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
 [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] static extern int GetClassName(IntPtr h,StringBuilder b,int max);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string s);
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 static string Name(IntPtr h){var b=new StringBuilder(120);GetClassName(h,b,120);return b.ToString();}
 public static bool Fill(int id,string target){
  bool done=false;
  EnumWindows((h,arg)=>{
   int pid;GetWindowThreadProcessId(h,out pid);
   if(pid!=id||Name(h)!="#32770")return true;
   IntPtr edit=IntPtr.Zero,save=IntPtr.Zero;
   EnumChildWindows(h,(c,x)=>{
     if(Name(c)=="Edit"&&GetDlgCtrlID(c)==1001)edit=c;
     if(Name(c)=="Button"&&GetDlgCtrlID(c)==1)save=c;
     return true;
   },IntPtr.Zero);
   if(edit==IntPtr.Zero||save==IntPtr.Zero)return true;
   System.Threading.Thread.Sleep(1800);
   SendMessage(edit,177,IntPtr.Zero,new IntPtr(-1));
   SendMessage(edit,194,new IntPtr(1),target);
   System.Threading.Thread.Sleep(550);
   done=PostMessage(save,245,IntPtr.Zero,IntPtr.Zero);
   return !done;
  },IntPtr.Zero);
  return done;
 }
}
"@
for($i=0;$i -lt 70;$i++){
 if([TraceSave]::Fill($appId,$target)){exit 0}
 Start-Sleep -Milliseconds 150
}
throw 'No save dialog for installed test process'