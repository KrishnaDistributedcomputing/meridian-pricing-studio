using System;
using System.ComponentModel.Design;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Interop;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;
using Task = System.Threading.Tasks.Task;

[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

namespace Meridian.VisualStudio
{
    [PackageRegistration(UseManagedResourcesOnly = true, AllowsBackgroundLoading = true)]
    [InstalledProductRegistration("Meridian Azure Planner", "Azure cost estimates, architecture and deployment planning", "1.0.0")]
    [ProvideMenuResource("Menus.ctmenu", 1)]
    [Guid("f1f8f1bb-fc76-459a-b8ed-e4e9e8b05427")]
    public sealed class MeridianPackage : AsyncPackage
    {
        private static readonly CommandID OpenPlanner = new CommandID(
            new Guid("b8b8940b-3fa0-4628-8f5a-03450a178f45"), 0x0100);

        protected override async Task InitializeAsync(CancellationToken cancellationToken, IProgress<ServiceProgressData> progress)
        {
            await base.InitializeAsync(cancellationToken, progress);
            await JoinableTaskFactory.SwitchToMainThreadAsync(cancellationToken);
            var commands = (IMenuCommandService)await GetServiceAsync(typeof(IMenuCommandService));
            var shell = (IVsUIShell)await GetServiceAsync(typeof(SVsUIShell));
            if (commands == null || shell == null)
                throw new InvalidOperationException("Visual Studio command services are unavailable.");
            commands.AddCommand(new MenuCommand((sender, args) => ShowPlanner(shell), OpenPlanner));
        }

        private static void ShowPlanner(IVsUIShell shell)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            Marshal.ThrowExceptionForHR(shell.GetDialogOwnerHwnd(out IntPtr owner));
            var planner = new PlannerWindow();
            planner.WindowStartupLocation = WindowStartupLocation.CenterOwner;
            new WindowInteropHelper(planner).Owner = owner;
            planner.ShowDialog();
        }
    }
}
