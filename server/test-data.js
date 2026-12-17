import {boundedInteger,choice,str,requireValue} from './validation.js';
import {createHash} from 'node:crypto';
export function generateData(input){
  const kind=choice(input.kind,['accounts','numbers','text'],'data type');
  const seed=str(input.seed??'testigo','Seed',{max:80,empty:false});
  const hash=(i)=>createHash('sha256').update(seed+'\0'+i).digest('hex').slice(0,12);
  if(kind==='accounts'){
    const count=boundedInteger(input.count,'Account count',1,100);
    return Array.from({length:count},(_,i)=>({id:'test-'+hash(i),name:'Synthetic Tester '+(i+1),email:'test-'+hash(i)+'@example.invalid',username:'test_'+hash(i),reference:'TEST-'+hash(i).toUpperCase()}));
  }
  if(kind==='numbers'){
    const min=boundedInteger(input.min,'Minimum',-1000000,1000000),max=boundedInteger(input.max,'Maximum',-1000000,1000000);
    requireValue(max>=min,'Maximum must be at least minimum.');
    return [...new Set([min-1,min,min+1,Math.floor((min+max)/2),max-1,max,max+1])].sort((a,b)=>a-b).map(value=>({value,expected:value>=min&&value<=max?'within range':'out of range'}));
  }
  const max=boundedInteger(input.maxLength,'Maximum length',1,1000);
  return [...new Set([0,1,max-1,max,max+1])].sort((a,b)=>a-b).map(length=>({length,value:'x'.repeat(length),expected:length<=max?'within maximum':'exceeds maximum'}));
}
export function generateDrafts(input){
  const feature=str(input.feature,'Synthetic feature name',{max:100});
  const suite='Draft review',make=(title,steps,expected,priority='medium')=>({title:feature+': '+title,suite,priority,kind:'manual',steps,expected});
  return [
    make('Happy path','Prepare valid synthetic inputs. Complete the documented workflow. Check its result.','The documented successful outcome occurs and the state is consistent.','high'),
    make('Required input','Omit one required field at a time. Attempt to continue.','The documented validation prevents an invalid operation and explains what is missing.','high'),
    make('Boundary inputs','Identify documented limits. Try one below, exactly at, and one above each boundary.','Inputs within documented limits are accepted; out-of-range values are handled according to requirements.'),
    make('Duplicate submission','Using a disposable test environment, repeat an operation with the same synthetic reference.','Duplicate behavior follows the specified requirement; no unintended duplicate records are created.','high'),
    make('Error recovery','In a disposable environment, simulate a documented transient failure, then retry after restoring the fixture.','The error is actionable and retry does not cause unintended partial or duplicate state.'),
    make('Permissions','Using authorized synthetic accounts, compare behavior for allowed and denied roles.','Access follows documented permissions; denied operations do not alter protected state.','high')
  ];
}
