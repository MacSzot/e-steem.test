function check(){if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera and microphone require HTTPS.');}
export async function connectCamera(video){check();const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});video.srcObject=stream;try{await video.play()}catch(e){stream.getTracks().forEach(t=>t.stop());throw e}return stream;}
export async function connectMicrophone(){check();return navigator.mediaDevices.getUserMedia({video:false,audio:true});}
