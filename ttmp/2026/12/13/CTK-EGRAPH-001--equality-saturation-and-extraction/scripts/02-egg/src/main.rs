// Export an independent observation for each input, without linking Rust into the workspace tests.
use egg::{rewrite, AstSize, Extractor, RecExpr, Runner, StopReason, SymbolLang};
use std::io::stdin;

fn main() {
    let rewrites = &[
        rewrite!("strength"; "(twice ?x)" => "(shift ?x)"),
        rewrite!("factor"; "(add (twice ?x) (twice ?y))" => "(twice (add ?x ?y))"),
        rewrite!("zero"; "(add ?x 0)" => "?x"),
    ];
    for line in stdin().lines() {
        let line = line.unwrap();
        let expr: RecExpr<SymbolLang> = line.parse().unwrap();
        let runner = Runner::<SymbolLang, ()>::default().with_expr(&expr).run(rewrites);
        assert!(matches!(runner.stop_reason, Some(StopReason::Saturated)));
        let (cost, best) = Extractor::new(&runner.egraph, AstSize).find_best(runner.roots[0]);
        println!("{expr}\t{cost}\t{best}");
    }
}
