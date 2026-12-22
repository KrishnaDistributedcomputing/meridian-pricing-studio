using System;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace Meridian.VisualStudio
{
    internal sealed class PlannerWindow : Window
    {
        const string Portal = "https://pricing.azuretools.wiki";
        const string Config = "{\r\n  \"servers\": {\r\n    \"meridian\": {\r\n      \"type\": \"http\",\r\n      \"url\": \"" + Portal + "/mcp/public\"\r\n    }\r\n  }\r\n}";
        static readonly Brush Navy = ColorOf("#112C4A"), Teal = ColorOf("#89E7DE"), Ink = ColorOf("#102D46");
        static readonly Brush Slate = ColorOf("#425C72"), Mist = ColorOf("#EFF5FA");
        static Brush ColorOf(string value)
        {
            var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(value));
            b.Freeze();
            return b;
        }

        readonly MeridianClient client = new MeridianClient();
        CancellationTokenSource active;
        bool closing;
        readonly ComboBox design = Choice("Architecture"), location = Choice("Azure region"),
            currency = Choice("Currency"), circuits = Choice("ExpressRoute circuits"),
            examples = Choice("Planning example"), quantity = Choice("Workload size");
        readonly Button loadExample = ActionButton("_Load example");
        readonly TextBlock status = Label("Loading public designs…", 13, Slate);
        readonly TextBlock description = Label("", 13, Slate);
        readonly Button run = ActionButton("_Generate plan"), cancel = ActionButton("Cancel"),
            copy = ActionButton("_Copy report"), library = ActionButton("_Reload designs"),
            open = ActionButton("View _architecture");
        readonly TabControl tabs = new TabControl { Background = Brushes.White, Padding = new Thickness(14) };
        readonly TextBox cost = Output("Cost details"), architecture = Output("Architecture narrative"),
            steps = Output("Deployment plan"), gaps = Output("Readiness checks");
        readonly TextBlock amount = Label("Choose a workload", 19, Brushes.White, true);
        readonly TextBlock detail = Label("Planning only  /  No resources will be deployed", 13, Teal);
        readonly StackPanel circuitField, quantityField;
        PlanSummary report;
        Architecture Selected => design.SelectedItem as Architecture;
        int? Quantity => PlannerSizing.For(Selected?.Id)==null ? null :
            (Selected.Id=="expressroute" ? circuits.SelectedItem : quantity.SelectedItem) as int?;

        PlanningExample currentExample;
        readonly Button resetExample = ActionButton("Clear example");

        static readonly string[][] Regions = {
            new[] { "australiacentral", "Australia Central" },
            new[] { "australiacentral2", "Australia Central 2 (restricted)" },
            new[] { "australiaeast", "Australia East" },
            new[] { "australiasoutheast", "Australia Southeast" },
            new[] { "austriaeast", "Austria East" },
            new[] { "belgiumcentral", "Belgium Central" },
            new[] { "brazilsouth", "Brazil South" },
            new[] { "brazilsoutheast", "Brazil Southeast (restricted)" },
            new[] { "canadacentral", "Canada Central" },
            new[] { "canadaeast", "Canada East" },
            new[] { "centralindia", "Central India" },
            new[] { "centralus", "Central US" },
            new[] { "chilecentral", "Chile Central" },
            new[] { "denmarkeast", "Denmark East" },
            new[] { "eastasia", "East Asia" },
            new[] { "eastus", "East US" },
            new[] { "eastus2", "East US 2" },
            new[] { "francecentral", "France Central" },
            new[] { "francesouth", "France South (restricted)" },
            new[] { "germanynorth", "Germany North (restricted)" },
            new[] { "germanywestcentral", "Germany West Central" },
            new[] { "indiasouthcentral", "India South Central" },
            new[] { "indonesiacentral", "Indonesia Central" },
            new[] { "israelcentral", "Israel Central" },
            new[] { "italynorth", "Italy North" },
            new[] { "japaneast", "Japan East" },
            new[] { "japanwest", "Japan West" },
            new[] { "koreacentral", "Korea Central" },
            new[] { "koreasouth", "Korea South" },
            new[] { "malaysiawest", "Malaysia West" },
            new[] { "mexicocentral", "Mexico Central" },
            new[] { "newzealandnorth", "New Zealand North" },
            new[] { "northcentralus", "North Central US" },
            new[] { "northeurope", "North Europe" },
            new[] { "norwayeast", "Norway East" },
            new[] { "norwaywest", "Norway West (restricted)" },
            new[] { "polandcentral", "Poland Central" },
            new[] { "qatarcentral", "Qatar Central" },
            new[] { "saudiarabiaeast", "Saudi Arabia East (preview)" },
            new[] { "southafricanorth", "South Africa North" },
            new[] { "southafricawest", "South Africa West (restricted)" },
            new[] { "southcentralus", "South Central US" },
            new[] { "southindia", "South India" },
            new[] { "southeastasia", "Southeast Asia" },
            new[] { "southeastasia3", "Southeast Asia 3 (preview)" },
            new[] { "spaincentral", "Spain Central" },
            new[] { "swedencentral", "Sweden Central" },
            new[] { "swedensouth", "Sweden South (restricted)" },
            new[] { "switzerlandnorth", "Switzerland North" },
            new[] { "switzerlandwest", "Switzerland West (restricted)" },
            new[] { "taiwannorth", "Taiwan North" },
            new[] { "taiwannorthwest", "Taiwan Northwest (restricted)" },
            new[] { "uaecentral", "UAE Central (restricted)" },
            new[] { "uaenorth", "UAE North" },
            new[] { "uksouth", "UK South" },
            new[] { "ukwest", "UK West" },
            new[] { "westcentralus", "West Central US" },
            new[] { "westeurope", "West Europe" },
            new[] { "westindia", "West India" },
            new[] { "westus", "West US" },
            new[] { "westus2", "West US 2" },
            new[] { "westus3", "West US 3" },
        };

        public PlannerWindow()
        {
            Title = "Meridian Azure Planner";
            Width = Math.Min(990, SystemParameters.WorkArea.Width);
            Height = Math.Min(790, SystemParameters.WorkArea.Height);
            MinWidth = Math.Min(740, Width); MinHeight = Math.Min(560, Height);
            Background = Mist; Foreground = Ink; FontFamily = new FontFamily("Segoe UI"); FontSize = 14;
            ShowInTaskbar = false;
            var root = new DockPanel { LastChildFill = true };
            root.Height = 660;
            var viewport = new ScrollViewer { VerticalScrollBarVisibility=ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled, Content=root };
            viewport.SizeChanged += (s,e)=>root.Height=Math.Max(660,e.NewSize.Height);
            Content=viewport;
            var header = new StackPanel();
            header.Children.Add(Label("MERIDIAN    /    AZURE PLANNING                                     PUBLIC MCP", 12, Teal, true));
            amount.Margin = new Thickness(0,6,0,2);
            header.Children.Add(amount); header.Children.Add(detail);
            Add(root, new Border { Background = Navy, Padding = new Thickness(22,15,22,16), Child = header }, Dock.Top);

            var form = new StackPanel { Margin = new Thickness(20,14,20,0) };
            var sampleRow = new DockPanel { Margin = new Thickness(0,0,0,8) };
            var caption = Label("Try an example",13,Ink,true);
            caption.Margin = new Thickness(0,6,12,0);
            examples.Margin = new Thickness(0,0,8,4);
            examples.ItemsSource = PlanningExample.All;
            examples.SelectedIndex = 0;
            loadExample.ToolTip = "Replace the current inputs and clear the report. No pricing request is sent.";
            Add(sampleRow,caption,Dock.Left);
            resetExample.ToolTip = "Return to manual sizing and remove the example's extra quantities and recovery targets.";
            Add(sampleRow,resetExample,Dock.Right);
            Add(sampleRow,loadExample,Dock.Right);
            sampleRow.Children.Add(examples);
            KeyboardNavigation.SetTabIndex(examples,0);
            KeyboardNavigation.SetTabIndex(loadExample,1);
            KeyboardNavigation.SetTabIndex(resetExample,2);
            form.Children.Add(sampleRow);
            var input = new Grid();
            foreach (var weight in new[] { 3.0, 2.1, .95, 1.12 })
                input.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(weight, GridUnitType.Star) });
            Field(input,0,"Architecture",design);
            Field(input,1,"Azure region",location);
            Field(input,2,"Currency",currency);
            circuitField = Field(input,3,"Circuits",circuits);
            quantityField = Field(input,3,"Size",quantity);
            form.Children.Add(input);
            description.Margin = new Thickness(0,7,4,9);
            description.MaxHeight = 60;
            form.Children.Add(description);
            var actions = new WrapPanel();
            actions.Children.Add(run); actions.Children.Add(cancel); actions.Children.Add(library); actions.Children.Add(open);
            form.Children.Add(actions);
            status.Margin = new Thickness(0,6,0,12);
            AutomationProperties.SetLiveSetting(status, AutomationLiveSetting.Polite);
            form.Children.Add(status);
            Add(root,form,Dock.Top);

            var footer = new StackPanel { Margin = new Thickness(20,10,20,12) };
            var links = new WrapPanel();
            Button agent = ActionButton("Ask _Meridian"), config = ActionButton("Copy MCP setup"), verify = ActionButton("Azure Pricing Calculator");
            links.Children.Add(copy); links.Children.Add(agent); links.Children.Add(config); links.Children.Add(verify);
            footer.Children.Add(links);
            footer.Children.Add(Label("Only public workload inputs are sent. Verify the final estimate in Azure Pricing Calculator.",12,Slate));
            Add(root,footer,Dock.Bottom);
            tabs.Margin = new Thickness(20,0,20,0);
            AddTab("Costs",cost); AddTab("Architecture",architecture); AddTab("Deployment plan",steps); AddTab("Readiness",gaps);
            root.Children.Add(tabs);
            location.ItemsSource = Regions.Select(x=>x[1]).ToArray();
            location.SelectedIndex = Array.FindIndex(Regions,r=>r[0]=="eastus");
            currency.ItemsSource = new[]{ "USD", "CAD", "EUR", "GBP", "AUD", "JPY", "INR", "CHF", "BRL", "SGD", "SEK", "NOK", "NZD" };
            currency.SelectedIndex = 0;
            circuits.ItemsSource = PlannerSizing.For("expressroute").Choices; circuits.SelectedIndex = 1;
            design.SelectionChanged += (s,e)=>{ currentExample=null; ConfigureSize(); ClearResult(); };
            location.SelectionChanged += (s,e)=>{ currentExample=null; ClearResult(); };
            currency.SelectionChanged += (s,e)=>ClearResult();
            circuits.SelectionChanged += (s,e)=>ClearResult();
            quantity.SelectionChanged += (s,e)=>{ if(!Quantity.HasValue) currentExample=null; ClearResult(); };
            resetExample.Click += (s,e)=>{ currentExample=null; ConfigureSize(); ClearResult(); };
            loadExample.Click += LoadExample;
            run.IsDefault = true;
            examples.IsKeyboardFocusWithinChanged += (s,e)=>run.IsDefault=!examples.IsKeyboardFocusWithin;
            run.Click += GeneratePlan;
            cancel.Click += (s,e)=>active?.Cancel();
            library.Click += LoadDesigns;
            config.Click += (s,e)=>CopyText(Config,"MCP configuration copied. Merge the meridian entry into your solution’s .mcp.json.");
            open.Click += (s,e)=>{ if (Selected!=null) Launch(Portal+"/architectures/"+Uri.EscapeDataString(Selected.Id)); };
            agent.Click += (s,e)=>Launch(Portal+"/assistant"+(Selected==null?"":"?prompt="+Uri.EscapeDataString(Prompt())));
            verify.Click += (s,e)=>Launch("https://azure.microsoft.com/en-us/pricing/calculator/");
            copy.Click += (s,e)=>{ if(report!=null) CopyText(Markdown(),"Report copied as Markdown."); };
            Closed += (s,e)=> { closing=true; active?.Cancel(); client.Dispose(); };
            ClearResult();
            Loaded += LoadDesigns;
        }

        static void Add(DockPanel panel, UIElement child, Dock side)
        {
            DockPanel.SetDock(child,side); panel.Children.Add(child);
        }
        static TextBlock Label(string text,double size,Brush color,bool bold=false) =>
            new TextBlock { Text=text, FontSize=size, Foreground=color, FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal,
                            TextWrapping=TextWrapping.Wrap };
        static ComboBox Choice(string name)
        {
            var combo=new ComboBox { MinHeight=30, VerticalContentAlignment=VerticalAlignment.Center, IsTextSearchEnabled=true,
                ToolTip=name+" · Type to select" };
            AutomationProperties.SetName(combo,name); return combo;
        }
        static StackPanel Field(Grid parent, int index, string label, ComboBox control)
        {
            var field=new StackPanel { Margin=new Thickness(0,0,8,0) };
            var caption=Label(label,13,Ink,true); caption.Margin=new Thickness(0,0,0,5);
            field.Children.Add(caption); field.Children.Add(control); Grid.SetColumn(field,index); parent.Children.Add(field);
            return field;
        }
        static Button ActionButton(string name) =>
            new Button { Content=name, Padding=new Thickness(12,5,12,5), MinHeight=30, Margin=new Thickness(0,0,7,4) };
        static TextBox Output(string name)
        {
            var box=new TextBox { Background=Brushes.White, Foreground=Ink, IsReadOnly=true, BorderThickness=new Thickness(0),
                TextWrapping=TextWrapping.Wrap, VerticalScrollBarVisibility=ScrollBarVisibility.Auto, AcceptsReturn=true,
                FontSize=14, Padding=new Thickness(3) };
            AutomationProperties.SetName(box,name);
            return box;
        }
        void AddTab(string title, TextBox content) =>
            tabs.Items.Add(new TabItem { Header=title, Content=content, Padding=new Thickness(12,6,12,6) });
        void ConfigureSize()
        {
            var sizing=PlannerSizing.For(Selected?.Id);
            quantity.ItemsSource=null;
            if(sizing==null || Selected.Id=="expressroute") return;
            ((TextBlock)quantityField.Children[0]).Text=sizing.Caption;
            AutomationProperties.SetName(quantity,sizing.Unit);
            quantity.ToolTip="Choose "+sizing.Unit+" or use the template default.";
            quantity.ItemsSource=new object[]{"Template"}.Concat(sizing.Choices.Cast<object>()).ToArray();
            quantity.SelectedIndex=0;
        }
        void LoadExample(object sender, RoutedEventArgs e)
        {
            var sample=examples.SelectedItem as PlanningExample;
            if(active!=null || sample==null) return;
            var model=design.Items.OfType<Architecture>().FirstOrDefault(m=>m.Id==sample.Id);
            int index=Array.FindIndex(Regions,r=>r[0]==sample.Region);
            if(model==null || index<0 || !currency.Items.Contains(sample.Currency) ||
                PlannerSizing.For(sample.Id)?.Choices.Contains(sample.Size)!=true)
            {
                status.Text="Example unavailable. Reload designs or choose another example. Your inputs are unchanged.";
                return;
            }
            design.SelectedItem=model;
            location.SelectedIndex=index;
            currency.SelectedItem=sample.Currency;
            if(sample.Id=="expressroute") circuits.SelectedItem=sample.Size;
            else quantity.SelectedItem=sample.Size;
            currentExample=sample;
            ClearResult();
            status.Text="Example loaded. Review the inputs, then choose Generate plan.";
        }
        string SizeDescription() => Quantity+" "+(Selected.Id=="expressroute" && Quantity==1?"circuit":PlannerSizing.For(Selected.Id).Unit);
        string Prompt() => "Plan "+Selected.Id+" in "+Regions[location.SelectedIndex][0]+" in "+currency.SelectedItem+
            (Quantity.HasValue?" with "+SizeDescription():"")+
            (currentExample==null?"":". "+currentExample.Scope+". Production deployment plan.");
        void UpdateControls()
        {
            bool busy=active!=null;
            run.IsEnabled = !busy && Selected!=null && location.SelectedIndex>=0 && currency.SelectedIndex>=0;
            cancel.IsEnabled=busy; library.IsEnabled=!busy;
            design.IsEnabled=location.IsEnabled=currency.IsEnabled=circuits.IsEnabled=!busy;
            quantity.IsEnabled=examples.IsEnabled=!busy;
            loadExample.IsEnabled=!busy && design.Items.Count>0;
            resetExample.Visibility=currentExample==null?Visibility.Collapsed:Visibility.Visible;
            resetExample.IsEnabled=!busy;
            open.IsEnabled=Selected!=null; copy.IsEnabled=report!=null && !busy;
            circuitField.Visibility=Selected?.Id=="expressroute"?Visibility.Visible:Visibility.Collapsed;
            quantityField.Visibility=Selected?.Id!="expressroute" && PlannerSizing.For(Selected?.Id)!=null
                ? Visibility.Visible : Visibility.Collapsed;
        }
        void ClearResult()
        {
            report=null;
            tabs.SelectedIndex=0;
            description.Text=currentExample==null ? Selected?.Purpose ?? "Select a reference architecture to see its scope."
                : "Example assumptions · "+currentExample.Scope+". Other fields use template defaults.";
            description.ToolTip=description.Text;
            amount.Text=Selected?.Title ?? "Meridian Azure Planner";
            detail.Text="Public Azure pricing  /  "+(Quantity.HasValue?SizeDescription():"Template defaults")+"  /  Production plan";
            cost.Text="Generate a plan to see price coverage, quantities and monthly line items.\n\n"+
                "Check template assumptions, offer availability and regional capacity before committing to a budget.";
            if(currentExample!=null) cost.Text=currentExample.Review+"\n\n"+cost.Text;
            architecture.Text=steps.Text=gaps.Text="Generate a plan to see these details.";
            status.Text=Selected==null?"Loading the architecture library…":design.Items.Count+" designs available. Unspecified quantities use the template defaults.";
            UpdateControls();
        }

        void LoadDesigns(object sender, RoutedEventArgs e) { _ = ExecuteAsync(true); }
        void GeneratePlan(object sender, RoutedEventArgs e) { _ = ExecuteAsync(false); }
        async Task ExecuteAsync(bool refresh)
        {
            if(active!=null || closing || (!refresh && Selected==null)) return;
            var work=active=new CancellationTokenSource();
            try
            {
                ClearResult();
                status.Text=refresh?"Retrieving the public library…":"Checking Azure rates and preparing a design and rollout…";
                if(refresh)
                {
                    string prior=Selected?.Id ?? "expressroute";
                    Architecture[] models=await client.SearchAsync(work.Token);
                    work.Token.ThrowIfCancellationRequested();
                    if(models.Length==0) throw new InvalidOperationException("No designs returned. Reload the library.");
                    design.ItemsSource=models.OrderBy(m=>m.Title).ToArray();
                    design.SelectedItem=models.FirstOrDefault(m=>m.Id==prior) ?? models[0];
                    ClearResult();
                }
                else
                {
                    var result=await client.PlanSizedAsync(Selected.Id, Regions[location.SelectedIndex][0],
                        (string)currency.SelectedItem, Quantity, work.Token, currentExample);
                    work.Token.ThrowIfCancellationRequested();
                    Render(result); report=result;
                }
            }
            catch(OperationCanceledException) { status.Text=work.IsCancellationRequested?"Request cancelled.":"Request timed out. Try again."; }
            catch(InvalidOperationException ex) { status.Text=ex.Message; }
            catch(Exception) { status.Text="Could not retrieve the plan. Check your internet connection and try again."; }
            finally
            {
                active=null; work.Dispose();
                if(!closing) UpdateControls();
            }
        }
        static string Amount(string raw,string unit)
        {
            if(!decimal.TryParse(raw,NumberStyles.Float,CultureInfo.InvariantCulture,out var value) || value<0) return "Unpriced";
            if(value==0) return "No additional charge";
            if(value<0.01m) return "Under "+unit+" 0.01";
            return unit+" "+value.ToString("N2",CultureInfo.InvariantCulture);
        }
        static void List(StringBuilder output, string title, string[] values)
        {
            if(values.Length==0) return;
            output.AppendLine("### "+title).AppendLine();
            foreach(string v in values) output.AppendLine("- "+v);
            output.AppendLine();
        }
        void Render(PlanSummary result)
        {
            bool complete=result.Coverage=="complete" && result.Monthly!=null;
            string price=Amount(complete?result.Monthly:result.PricedSubtotal,result.Currency);
            amount.Text=(complete?"Planning estimate":"Priced subtotal")+"   ·   "+price+(price=="Unpriced"?"":" / month");
            detail.Text=location.SelectedItem+"   /   "+result.ComponentCount+" components   /   "+result.FlowCount+
                " flows   /   "+result.Steps.Length+" steps   /   Readiness "+result.Readiness;
            status.Text=complete?"Review defaults and exclusions before confirming this price.":
                "Incomplete estimate. Check unpriced items and the Readiness tab before using this subtotal.";
            var lines=new StringBuilder();
            lines.AppendLine(amount.Text).AppendLine("Coverage · "+result.Coverage).AppendLine();
            if(currentExample!=null) lines.AppendLine(Prompt()).AppendLine(currentExample.Review).AppendLine();
            if(!complete) lines.AppendLine("No final total is available. Missing charges are excluded from this subtotal.").AppendLine();
            if(complete) lines.AppendLine("Annual · "+Amount(result.Annual,result.Currency)+"   /   Upfront · "+Amount(result.Upfront,result.Currency)).AppendLine();
            int i=0;
            foreach(var row in result.Lines)
            {
                lines.AppendLine((++i)+". "+row.Service+"   ·   "+Amount(row.Monthly,result.Currency)+"   ·   "+row.Status);
                lines.AppendLine("   "+row.Sku+"   /   "+row.Meter);
                lines.AppendLine("   "+row.Region+" · "+row.Quantity+" "+row.Unit+" · "+row.SourceId+" · "+row.AsOf);
                if(row.Upfront!=null && row.Upfront!="0") lines.AppendLine("   Upfront · "+Amount(row.Upfront,result.Currency));
                lines.AppendLine();
            }
            List(lines,"Pricing warnings",result.Warnings);
            List(lines,"Template defaults",result.DefaultsUsed);
            List(lines,"Exclusions",result.Exclusions);
            lines.AppendLine(result.Guidance);
            cost.Text=lines.ToString();
            architecture.Text=result.Narrative;
            var sequence=new StringBuilder();
            sequence.AppendLine("Proposed "+result.Environment+" rollout · Human review required").AppendLine();
            i=0;
            foreach(var item in result.Steps)
            {
                sequence.AppendLine((++i)+". "+item.Phase+"   /   "+item.OwnerRole)
                    .AppendLine(item.Task).AppendLine("Acceptance · "+item.Acceptance)
                    .AppendLine("Rollback · "+item.Rollback).AppendLine();
            }
            steps.Text=sequence.ToString();
            var notes=new StringBuilder("Readiness · "+result.Readiness);
            notes.AppendLine().AppendLine("No Azure resources have been deployed or changed.").AppendLine();
            List(notes,"Blocking decisions",result.Blockers);
            List(notes,"Pricing warnings",result.Warnings);
            List(notes,"Exclusions",result.Exclusions);
            gaps.Text=notes.ToString();
            foreach(var box in new[]{cost,architecture,steps,gaps}) box.ScrollToHome();
        }

        string Markdown()
        {
            var md=new StringBuilder("# "+Selected.Title);
            md.AppendLine().AppendLine();
            if(currentExample==null) md.AppendLine(Prompt()).AppendLine();
            foreach(var box in new[]{cost,architecture,steps,gaps})
            {
                md.AppendLine("## "+AutomationProperties.GetName(box)).AppendLine().AppendLine(box.Text).AppendLine();
            }
            return md.AppendLine(Portal+"/architectures/"+report.ArchitectureId).ToString();
        }
        void CopyText(string text,string message)
        {
            try { Clipboard.SetText(text); status.Text=message; }
            catch(System.Runtime.InteropServices.ExternalException) { status.Text="The clipboard is busy. Try copying again."; }
        }
        void Launch(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute=true }); }
            catch(Exception) { status.Text="Could not open your browser. Visit "+Portal+"/agents for setup."; }
        }
    }
}
